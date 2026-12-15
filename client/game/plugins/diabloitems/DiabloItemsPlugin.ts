import { GameState } from "@runelite/api/GameState";
import { GameState as ClientGameState } from "../../login/GameState";
import type { GameStateChanged, PluginMessage } from "@runelite/api/events";
import { Plugin, type PluginDescriptor } from "@runelite/client/plugins/Plugin";
import { CLIENT_TOKEN, inject } from "@runelite/client/plugins/PluginInjector";
import type { Tooltip } from "@runelite/client/ui/overlay/tooltip/TooltipManager";
import { collectWidgetsAtPointAcrossRoots } from "../../../widgets/menu/utils";
import type { OsrsClient } from "../../OsrsClient";
import { affixSlot, ItemAffixState } from "./ItemAffixState";
import { EquipmentEffectsPanel } from "./EquipmentEffectsPanel";
import { NativeAffixTooltip, type AffixHoverOptions } from "./NativeAffixTooltip";
import { ItemRarityOutline } from "./ItemRarityOutline";
import { send } from "../../../network/ServerConnection";
import { isItemDragActive } from "../../widgets/interaction/widgetDragHelpers";
import type { ItemSpriteDrawContext } from "../../../widgets/gl/widgetsGl/glRenderOpts";
import type { WidgetNode } from "../../../widgets/WidgetNode";
import type { SimpleMenuEntry } from "../../../ui/menu/MenuEngine";
import { MenuOpcode } from "../../../ui/menu/MenuState";
import type { MenuTransformContext } from "../../../ui/menu/menuTransforms";
import type { WidgetDragEvent, WidgetOverlay } from "../ClientPluginManager";
import {
    INVENTORY, BANKSIDE, TRADESIDE, BANKMAIN, WORNITEMS, EQUIPMENT, TRADEMAIN, INDEXED_BOOK,
} from "@runelite/api/gameval/InterfaceID";
import { BANK_INSERTMODE } from "@runelite/api/gameval/VarbitID";

const INDEXED_BOOK_TITLE = (INDEXED_BOOK << 16) | 6;
const FIELDBOOK_TITLE = "The Enchanter's Fieldbook";
const ITEM_GROUPS = [INVENTORY, BANKSIDE, TRADESIDE, BANKMAIN, WORNITEMS, EQUIPMENT, TRADEMAIN];
type WidgetName = Pick<WidgetNode, "opBase" | "dataText"> & { applied: string };

/** Displays server-authorized item-instance affixes in the native tooltip overlay. */
export class DiabloItemsPlugin extends Plugin {
    static descriptor: PluginDescriptor = {
        name: "Item Affixes", hidden: true, configKey: "diabloitemsplugin",
        description: "Show rolled affixes and equipment statistics on item hover",
    };
    private readonly client: OsrsClient;
    readonly state = new ItemAffixState();
    private readonly nativeTooltip = new NativeAffixTooltip();
    private readonly effectsPanel = new EquipmentEffectsPanel(
        () => this.client.widgetManager,
        (text, font) => this.client.cs2Vm?.context?.getTextWidth?.(text, font),
        (script, args) => this.client.runClientScriptWithInts?.(script, args),
    );
    private readonly rarityOutline = new ItemRarityOutline();
    private readonly names = new Map<WidgetNode, WidgetName>();
    readonly affixOverlay: WidgetOverlay = {
        signature: () => {
            this.syncNativeTooltip();
            // Suppression can change after the host snapshots its dirty widgets.
            return JSON.stringify([this.pointerTooltipSuppressed(), this.refreshWidgetNames()]);
        },
        draw: () => [],
        drawItemSprite: (context) => this.drawOutline(context),
    };

    constructor(client?: OsrsClient) {
        super();
        this.client = client ?? inject<OsrsClient>(CLIENT_TOKEN);
    }

    protected async shutDown(): Promise<void> { this.reset(); }

    private isActive(): boolean {
        return this.isStarted() && this.state.available && this.client.gameState === ClientGameState.LOGGED_IN;
    }

    widgetOverlays(): WidgetOverlay[] {
        return this.isActive() ? [this.affixOverlay] : [];
    }

    updateWidgetLayout(): void {
        if (this.isActive()) this.fitNativeModals(true);
    }

    private fitNativeModals(enabled: boolean): void {
        const manager = this.client.widgetManager;
        if (!manager?.getWidgetByUid) return;
        const book = manager.getWidgetByUid(INDEXED_BOOK << 16);
        if (book?.uid === (INDEXED_BOOK << 16)) {
            const fieldbook = manager.getWidgetByUid(INDEXED_BOOK_TITLE)?.text === FIELDBOOK_TITLE;
            book.fitToViewport = enabled && fieldbook ? "resizable" : undefined;
        }
        const equipment = manager.getWidgetByUid(EQUIPMENT << 16);
        if (equipment?.uid === (EQUIPMENT << 16)) {
            equipment.fitToViewport = enabled && this.state.equipmentEffects.length ? "resizable" : undefined;
        }
    }

    onPluginMessage(event: PluginMessage): void {
        if (event.channel !== "diablo-items" || event.name || !this.state.update(event.data)) return;
        if (!this.isActive() || event.data.set || event.data.more === true) return;
        this.refreshWidgetNames();
        if (event.data.scope === "equipment") this.effectsPanel.update(this.state.equipmentEffects);
        this.syncNativeTooltip();
    }

    onInventorySlotMove(from: number, to: number): void {
        if (this.isActive()) this.state.predictMove("inventory", from, to);
    }

    onWidgetDragComplete({ source, target }: WidgetDragEvent): boolean {
        if (!this.isActive()) return false;
        const group = source.uid >>> 16;
        if ((group !== BANKSIDE && group !== BANKMAIN) || (target.uid >>> 16) !== group) return false;
        const from = affixSlot(source), to = affixSlot(target);
        if (from && to && from.scope === to.scope && (from.scope === "inventory" || from.scope === "bank")) {
            const insert = from.scope === "bank" && this.client.varManager?.getVarbit(BANK_INSERTMODE) === 1;
            this.state.predictMove(from.scope, from.slot, to.slot, insert);
        }
        return false;
    }

    onScriptFinished(scriptId: number): void {
        if (!this.isActive()) return;
        this.effectsPanel.scriptFinished(scriptId, this.state.equipmentEffects);
        if (scriptId === 3281 || scriptId === 3282) this.refreshWidgetNames();
        if ([4725,4726,4728].includes(scriptId)) this.syncNativeTooltip();
    }

    private syncNativeTooltip():void {
        if (!this.isActive()) {
            this.nativeTooltip.restore();
            return;
        }
        if (this.pointerTooltipSuppressed()) {
            this.nativeTooltip.hide(this.client);
            return;
        }
        const description=this.tooltip();
        if(!description||!this.nativeTooltip.inject(this.client,description.text,description))this.nativeTooltip.restore();
    }

    private pointerTooltipSuppressed(): boolean {
        const client = this.client;
        return client.menuOpen || !!(client.renderer?.canvas as any)?.__ui?.menu?.open
            || isItemDragActive(client.getWidgetInteractionState?.());
    }

    transformMenuEntries(entries:SimpleMenuEntry[],context:MenuTransformContext):SimpleMenuEntry[] {
        if(!this.isActive()||context.surface==='world'||context.widgetId===undefined)return entries;
        const widget = context.widget ?? this.client.widgetManager?.getWidgetByUid?.(context.widgetId);
        const slot=affixSlot(context.widget ?? (widget && widget.childIndex === context.childIndex
            ? widget : {uid:context.widgetId,childIndex:context.childIndex}));
        const itemId = (context.itemId ?? -1) >= 0 ? context.itemId!
            : widget ? this.displayedItem(widget, slot?.scope) : -1;
        if(!slot||itemId<0)return entries;
        const base=this.client.objTypeLoader?.load(itemId)?.name;
        const itemEntry = this.state.entry(slot.scope, slot.slot, itemId);
        const name=itemEntry?.text.split('<br>')[0]
            ?? (base?`<col=ffffff>${base}</col>`:undefined);
        if(!name)return entries;
        const result = entries.map(entry=>{
            if(!entry.target)return entry;
            const arrow=entry.target.lastIndexOf(' -> ');
            return {...entry,target:(arrow>=0?entry.target.slice(0,arrow+4):'')+name};
        });
        const piece = itemEntry?.setPiece;
        if (context.menu && piece && this.state.setDetails(piece)) {
            const at = result.findIndex(entry => entry.option === "Examine" || entry.option === "Cancel");
            result.splice(at < 0 ? result.length : at, 0, {
                option: "View set", target: name, itemId, opcode: MenuOpcode.Custom,
                onClick: (_x, _y, click) => {
                    click?.closeMenu?.();
                    send({ type: "plugin_message", payload: { channel: "diablo-items", data: {
                        type: "view-set", ...slot, itemId, ...piece,
                    } } });
                },
            });
        }
        return result;
    }

    private refreshWidgetNames(): [scope: string, slot: number, id: number, color: number][] {
        const manager = this.client.widgetManager;
        if (!this.isActive() || !manager) return [];
        const outlines: [string, number, number, number][] = [];
        const seen = new Set<WidgetNode>();
        const named = new Set<WidgetNode>();
        const visit = (widget: WidgetNode | null) => {
            if (!widget || seen.has(widget) || widget.hidden || widget.isHidden) return;
            seen.add(widget);
            const slot = affixSlot(widget);
            const itemId = this.displayedItem(widget, slot?.scope);
            if (itemId >= 0 && slot) {
                const entry = this.state.entry(slot.scope, slot.slot, itemId);
                const base = this.client.objTypeLoader?.load(itemId)?.name;
                const name = entry?.text.split('<br>')[0] ?? (base ? `<col=ffffff>${base}</col>` : undefined);
                if (name) {
                    named.add(widget);
                    this.applyWidgetName(widget, name);
                }
                if ((slot.scope === "inventory" || slot.scope === "bank") && typeof entry?.color === "number" && Number.isInteger(entry.color)) {
                    outlines.push([slot.scope, slot.slot, itemId, entry.color]);
                }
            }
            for (const child of widget.children ?? []) visit(child);
        };
        for (const group of ITEM_GROUPS) {
            for (const widget of manager.getWidgetsForGroup?.(group) ?? []) {
                if (!manager.isEffectivelyHidden?.(widget.uid)) visit(widget);
            }
        }
        for (const widget of this.names.keys()) {
            if (!named.has(widget)) this.restoreWidgetName(widget);
        }
        return outlines;
    }

    private applyWidgetName(widget: WidgetNode, name: string): void {
        const previous = this.names.get(widget);
        if (previous?.applied === name && widget.opBase === name && widget.dataText === name) return;
        this.names.set(widget, {
            applied: name,
            opBase: previous && widget.opBase === previous.applied ? previous.opBase : widget.opBase,
            dataText: previous && widget.dataText === previous.applied ? previous.dataText : widget.dataText,
        });
        widget.opBase = name;
        widget.dataText = name;
        this.invalidateWornName(widget);
    }

    private restoreWidgetName(widget: WidgetNode): void {
        const previous = this.names.get(widget);
        if (!previous) return;
        this.names.delete(widget);
        if (widget.opBase === previous.applied) widget.opBase = previous.opBase;
        if (widget.dataText === previous.applied) widget.dataText = previous.dataText;
        this.invalidateWornName(widget);
    }

    private invalidateWornName(widget: WidgetNode): void {
        if ((widget.itemId ?? -1) < 0 && affixSlot(widget)?.scope === "equipment") {
            this.client.widgetManager?.invalidateWidgetRender?.(widget, "affixed-worn-action");
        }
    }

    private drawOutline(context: ItemSpriteDrawContext): void {
        if (!this.isActive()) return;
        const { widget } = context;
        const slot = affixSlot(widget);
        if ((slot?.scope !== "inventory" && slot?.scope !== "bank") || widget.itemId === undefined) return;
        const color = this.state.entry(slot.scope, slot.slot, widget.itemId)?.color;
        if (typeof color === "number" && Number.isInteger(color)) this.rarityOutline.draw(context, color);
    }

    private displayedItem(widget: {itemId?: number; children?: ({itemId?: number; hidden?: boolean; isHidden?: boolean} | null)[] | null}, scope?: string): number {
        if (widget.itemId !== undefined && widget.itemId >= 0) return widget.itemId;
        // The worn slot owns Remove/Examine. Its dynamic sprite carries the actual item ID.
        if (scope !== "equipment") return -1;
        return widget.children?.find(child => child && !child.hidden && !child.isHidden && (child.itemId ?? -1) >= 0)?.itemId ?? -1;
    }

    onGameStateChanged(event: GameStateChanged): void {
        if ([GameState.LOGIN_SCREEN, GameState.LOGGING_IN, GameState.HOPPING, GameState.CONNECTION_LOST].includes(event.getGameState())) {
            this.reset();
        }
    }

    private reset(): void {
        this.nativeTooltip.reset();
        this.rarityOutline.clear();
        if (this.state.available) {
            this.state.clear();
            this.effectsPanel.update([]);
            this.fitNativeModals(false);
            for (const widget of this.names.keys()) this.restoreWidgetName(widget);
        }
    }

    tooltip(): (Tooltip & AffixHoverOptions) | undefined {
        const client = this.client;
        const manager = client.widgetManager;
        if (!this.isActive() || !manager || this.pointerTooltipSuppressed()) return undefined;
        const x = Number(client.inputManager?.mouseX), y = Number(client.inputManager?.mouseY);
        if (!Number.isFinite(x) || !Number.isFinite(y) || x < 0 || y < 0) return undefined;
        const hits = collectWidgetsAtPointAcrossRoots(manager.getInputRoots(), x, y, new Map<number, boolean>(),
            (uid) => manager.getStaticChildrenByParentUid?.(uid) ?? [],
            (uid) => {
                const group = manager.interfaceParents?.get(uid)?.group;
                return group === undefined ? [] : manager.getAllGroupRoots(group);
            });
        let result: (Tooltip & AffixHoverOptions) | undefined;
        for (const widget of hits) {
            const slot = affixSlot(widget);
            if (!slot) continue;
            const itemId = this.displayedItem(widget, slot.scope);
            if (itemId < 0) continue;
            const entry = this.state.entry(slot.scope, slot.slot, itemId);
            const nativeBase = slot.scope === "equipment" ? this.client.objTypeLoader?.load(itemId)?.name : undefined;
            const bounds = { x: widget._absX, y: widget._absY, w: widget._absWidth, h: widget._absHeight };
            result = entry?.text ? { text: this.state.hoverText(entry), category: entry.category, nativeBase, bounds } : undefined;
        }
        return result;
    }
}
