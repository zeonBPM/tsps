import assert from "node:assert/strict";
import { GameState } from "../runelite/api/GameState";
import { GameStateChanged, PluginMessage } from "../runelite/api/events";
import { TooltipManager } from "../runelite/client/ui/overlay/tooltip/TooltipManager";
import { TooltipOverlay } from "../runelite/client/ui/overlay/tooltip/TooltipOverlay";
import { EquipmentEffectsPanel } from "../game/plugins/diabloitems/EquipmentEffectsPanel";
import { NativeAffixTooltip } from "../game/plugins/diabloitems/NativeAffixTooltip";
import { createCacheVm } from "../scripts/cache/cs2-sweep";
import { DiabloItemsPlugin } from "../game/plugins/diabloitems/DiabloItemsPlugin";
import { affixSlot, ItemAffixState } from "../game/plugins/diabloitems/ItemAffixState";
import { BANKMAIN, BANKSIDE, EQUIPMENT, INVENTORY, TRADEMAIN, WORNITEMS } from "../runelite/api/gameval/InterfaceID";
import { BANK_INSERTMODE } from "../runelite/api/gameval/VarbitID";
import { FONT_BOLD_12, FONT_PLAIN_11, FONT_PLAIN_12 } from "../ui/fonts";
import { deriveMenuEntriesForWidget } from "../widgets/menu/utils";
import { Inventory } from "../rs/inventory/Inventory";
import { renderWidgetTreeGL } from "../widgets/gl/widgetsGl/renderWidgetTree";
import { widgetEntriesToSimple } from "../ui/menu/MenuBridge";
import { setMenuTransform } from "../ui/menu/menuTransforms";
import { state as connection } from "../network/serverConnection/state";
import { encodeClientMessage } from "../network/packet/ClientBinaryEncoder";

async function testSetDetails() {
    const oldSocket = connection.socket;
    const packets: unknown[] = [];
    connection.socket = { readyState: WebSocket.OPEN, send: (packet: unknown) => packets.push(packet) } as WebSocket;
    const plugin = new DiabloItemsPlugin({ gameState: 30 } as any);
    await plugin.start();
    const send = (data: Record<string, unknown>) => plugin.onPluginMessage(new PluginMessage("diablo-items", data));
    const set = {
        id: "covenant", name: "Ashen Covenant",
        pieces: [{ id: "head", name: "Cowl", slot: "Helm" }, { id: "body", name: "Mantle", slot: "Bod" },
            { id: "legs", name: "Tassets", slot: "Legs", lines: ["<col=99ee99>+1 magic defence</col>"] }],
        bonuses: [{ pieces: 2, lines: ["<col=99ee99>+4 magic accuracy</col>", "<col=ff8888>-2 ranged defence</col>"] },
            { pieces: 3, lines: ["<col=99ee99>+2% magic damage</col>"] }],
    };
    const inventory = { uid: (INVENTORY << 16), childIndex: 4, itemId: 4151 };
    const entry = { slot: 4, itemId: 4151, text: "Covenant whip", setPiece: { setId: set.id, pieceId: "legs" } };
    setMenuTransform((entries, context) => plugin.transformMenuEntries(entries, context));
    try {
        send({ set });
        send({ scope: "inventory", reset: true, entries: [entry] });
        send({ scope: "equipment", reset: true, entries: [], equipmentEffects: ["+1 magic defence"] });
        send({ scope: "equipment", reset: true, more: true, entries: [], setProgress: [
            { id: set.id, worn: ["head", "body"], lines: set.bonuses[0].lines },
        ], equipmentEffects: set.bonuses[0].lines });
        assert.match(plugin.state.hoverText(entry), /0\/3 worn/, "progress waits for the complete snapshot");
        assert.deepEqual(plugin.state.equipmentEffects, ["+1 magic defence"], "equipment effects wait for the complete snapshot");
        send({ scope: "equipment", entries: [] });
        assert.deepEqual(plugin.state.equipmentEffects, set.bonuses[0].lines);
        const hover = plugin.state.hoverText(entry);
        assert.match(hover, /2\/3 worn.*Next at 3 pieces/);
        assert.ok(hover.includes("Active set effects</col><br>" + set.bonuses[0].lines.join("<br>")));
        assert.doesNotMatch(hover, /Mantle|magic damage|Tradeoffs|Benefits/);
        const ui: any = { menu: { open: true } };
        const choices = (chosenWidget: typeof inventory) => widgetEntriesToSimple([
            { option: "Wield", target: "Abyssal whip" }, { option: "Examine" }, { option: "Cancel" },
        ], { ui, chosenWidget, scheduleRender() {} });
        const menu = choices(inventory);
        assert.deepEqual(menu.map(row => row.option), ["Wield", "View set", "Examine", "Cancel"]);
        assert.ok(!choices({ ...inventory, childIndex: 5 }).some(row => row.option === "View set"),
            "same-base unmodified copies do not inherit a set's menu");
        const wornMenu = choices({ uid: WORNITEMS << 16 | 18, childIndex: -1, itemId: -1,
            children: [{ itemId: 4151 }] } as any);
        assert.ok(!wornMenu.some(row => row.option === "View set"), "inventory metadata cannot leak to equipment");
        menu[1].onClick?.(undefined, undefined, { source: "menu", closeMenu: () => { ui.menu.open = false; } });
        assert.equal(ui.menu.open, false);
        assert.deepEqual(packets, [encodeClientMessage({ type: "plugin_message", payload: {
            channel: "diablo-items",
            data: { type: "view-set", scope: "inventory", slot: 4, itemId: entry.itemId, ...entry.setPiece },
        } })], "View set requests the clicked copy by scope, slot and piece");
        send({ scope: "equipment", reset: true, entries: [], setProgress: [] });
        assert.deepEqual(plugin.state.equipmentEffects, [], "an equipment reset clears stale effects");
        assert.match(plugin.state.hoverText(entry), /0\/3 worn/);
        const equipped = { ...entry, slot: 3 };
        send({ scope: "equipment", reset: true, entries: [equipped] });
        assert.ok(choices({ uid: WORNITEMS << 16 | 18, childIndex: -1, itemId: -1,
            children: [{ itemId: 4151 }] } as any).some(row => row.option === "View set"),
            "native worn action owners expose the set of their item sprite");
    } finally {
        setMenuTransform(undefined);
        await plugin.stop();
        connection.socket = oldSocket;
    }
}

async function main() {
    await testSetDetails();
    const state = new ItemAffixState();
    state.update({ scope: "inventory", reset: true, entries: [
        { slot: 0, itemId: 4151, text: "Brutal whip<br>+3 melee strength" },
        { slot: 1, itemId: 4151, text: "Keen whip<br>+8 slash accuracy" },
    ] });
    assert.notEqual(state.text("inventory", 0, 4151), state.text("inventory", 1, 4151));
    assert.equal(state.text("inventory", 0, 1205), undefined, "a stale base id cannot display another item's stats");
    assert.equal(state.text("equipment", 0, 4151), undefined);
    state.update({ scope: "inventory", reset: true, entries: [{ slot: -1, itemId: 4151, text: "bad" }] });
    assert.match(state.text("inventory", 0, 4151)!, /Brutal/, "invalid snapshots do not partially overwrite state");
    state.update({ scope: "inventory", reset: true, entries: [] });
    assert.equal(state.text("inventory", 0, 4151), undefined, "removal clears an old variant on a reused slot");
    state.update({ scope: "bank", reset: true, entries: [{ slot: 10, itemId: 4151, text: "first chunk" }] });
    state.update({ scope: "bank", reset: false, entries: [{ slot: 20, itemId: 4151, text: "second chunk" }] });
    assert.equal(state.text("bank", 10, 4151), "first chunk");
    assert.equal(state.text("bank", 20, 4151), "second chunk");
    const icon = (group: number, component: number, childIndex = -1) => ({ groupId: group, uid: (group << 16) | component, childIndex });
    assert.deepEqual(affixSlot(icon(INVENTORY, 0, 7)), { scope: "inventory", slot: 7 });
    assert.deepEqual(affixSlot(icon(BANKSIDE, 3, 7)), { scope: "inventory", slot: 7 });
    assert.deepEqual(affixSlot(icon(WORNITEMS, 18)), { scope: "equipment", slot: 3 });
    assert.deepEqual(affixSlot(icon(EQUIPMENT, 13)), { scope: "equipment", slot: 3 });
    assert.deepEqual(affixSlot(icon(BANKMAIN, 71)), { scope: "equipment", slot: 3 });
    assert.deepEqual(affixSlot({ ...icon(BANKMAIN, 0, 10), parentUid: (BANKMAIN << 16) | 12 }), { scope: "bank", slot: 10 });
    assert.equal(affixSlot(icon(BANKMAIN, 13, 10)), undefined, "only the bank item grid indexes stored items");
    assert.equal(affixSlot({ ...icon(BANKMAIN, 12, 10), jsListeners: { onDragComplete() {} } }), undefined,
        "a synthetic Bank Tags layout icon has no exact bank slot");
    assert.deepEqual(affixSlot(icon(TRADEMAIN, 25, 0)), { scope: "trade-own", slot: 0 });
    assert.deepEqual(affixSlot(icon(TRADEMAIN, 28, 0)), { scope: "trade-other", slot: 0 });
    assert.equal(affixSlot(icon(200, 1, 0)), undefined);

    const widget = { ...icon(INVENTORY, 0, 0), itemId: 4151, type: 5, x: 0, y: 0, width: 32, height: 32, hidden: false };
    const client: any = {
        gameState: 30, menuOpen: false, inputManager: { mouseX: 16, mouseY: 16 },
        widgetManager: { getInputRoots: () => [widget], getStaticChildrenByParentUid: () => [], interfaceParents: new Map() },
    };
    const tooltips = new TooltipManager();
    const plugin = new DiabloItemsPlugin(client);
    await plugin.start();
    client.objTypeLoader = { load: () => ({ name: "Abyssal whip" }) };
    client.widgetManager.getWidgetsForGroup = (group: number) => group === INVENTORY ? [widget] : [];
    const vanillaEntries = [{ option: "Wield", target: "<col=ff9040>Abyssal whip" }];
    plugin.onPluginMessage(new PluginMessage("diablo-items", { scope: "inventory", entries: [null] }));
    plugin.onInventorySlotMove(0, 1);
    assert.deepEqual(plugin.widgetOverlays(), [], "a world without valid server data has no companion overlay");
    assert.equal(plugin.transformMenuEntries(vanillaEntries, {
        surface: "widget", menu: true, widgetId: widget.uid, childIndex: 0, itemId: widget.itemId,
    }), vanillaEntries, "inactive worlds retain their native item labels");
    plugin.onPluginMessage(new PluginMessage("diablo-items", { scope: "inventory", reset: true, entries: [
        { slot: 0, itemId: 4151, text: "<col=ffff00>Brutal whip</col><br>+3 melee strength" },
        { slot: 1, itemId: 4151, text: "Keen whip<br>+8 slash accuracy" },
    ] }));
    assert.match(plugin.tooltip()!.text, /Brutal/);
    widget.childIndex = 1;
    assert.match(plugin.tooltip()!.text, /Keen/, "hover chooses the exact copy sharing a base id");
    assert.deepEqual(tooltips.getTooltips(),[],"affixes must not register a second overlay popup");
    plugin.onInventorySlotMove(0, 1);
    assert.match(plugin.tooltip()!.text, /Brutal/, "a predicted same-ID swap follows the exact copy");
    plugin.onPluginMessage(new PluginMessage("diablo-items", { scope: "inventory", move: [0, 1], entries: [
        { slot: 0, itemId: 4151, text: "Keen whip<br>+8 slash accuracy" },
        { slot: 1, itemId: 4151, text: "Brutal whip<br>+3 melee strength" },
    ] }));
    assert.match(plugin.tooltip()!.text, /Brutal/, "the server reply does not undo the visible swap");
    client.menuOpen = true;
    assert.equal(plugin.tooltip(), undefined);
    client.menuOpen = false;
    widget.hidden = true;
    assert.equal(plugin.tooltip(), undefined, "hidden item widgets cannot retain hover text");
    widget.hidden = false;
    plugin.onGameStateChanged(new GameStateChanged(GameState.LOADING));
    assert.match(plugin.tooltip()!.text, /Brutal/, "region loading preserves instance descriptions");
    plugin.onGameStateChanged(new GameStateChanged(GameState.LOGIN_SCREEN));
    assert.equal(plugin.tooltip(), undefined, "account changes clear all previous item descriptions");
    widget.childIndex = 0;
    client.widgetManager.getActiveTimerWidgets = () => [{ uid: 700, onTimer: [4725], children: [
        { type: 4, fontId: 494, text: "Wield Abyssal whip", _absX: 16, _absY: 40, _absWidth: 150, _absHeight: 30 },
    ] }];
    plugin.onPluginMessage(new PluginMessage("diablo-items", { scope: "inventory", reset: true,
        entries: [{ slot: 0, itemId: 4151, text: "Brutal whip<br>+3 melee strength" }] }));
    const draws: any[] = [];
    const overlay = new TooltipOverlay(tooltips, () => ({ x: 16, y: 16 }));
    const boxes = overlay.draw({ renderer: { canvas: { width: 400, height: 300 }, drawRect: (...args: any[]) => draws.push(args) },
        fontLoader: () => undefined } as any);
    assert.deepEqual(boxes,[],"no separate affix panel is drawn while the native popup is not ready");
    assert.equal(draws.length,0);
    Object.assign(widget, { x:10,y:20,_absX: 10, _absY: 20, _absWidth: 32, _absHeight: 32 });
    client.inputManager.mouseY=26;
    client.widgetManager.getWidgetsForGroup = (group: number) => group === INVENTORY ? [widget] : [];
    client.objTypeLoader={load:()=>({name:'Abyssal whip'})};
    Object.assign(widget, { opBase: "Native whip", dataText: "Original whip label" });
    const richName='<col=5599ff>Brutal</col> <col=ffffff>Abyssal whip</col> <col=5599ff>of Devotion</col>';
    plugin.onPluginMessage(new PluginMessage('diablo-items',{scope:'inventory',reset:true,entries:[{slot:0,itemId:4151,text:richName+'<br>Rare'}]}));
    assert.equal((widget as any).opBase,richName,'native widget labels receive the same white base and rarity-colored modifiers');
    const menuContext:any={surface:'inventory',menu:false,widgetId:INVENTORY<<16,childIndex:0,itemId:4151};
    const action=()=>{};
    const menu=plugin.transformMenuEntries([{option:'Wield',target:'<col=ff9040>Abyssal whip',onClick:action},{option:'Cancel'}],menuContext);
    assert.deepEqual(menu,[{option:'Wield',target:richName,onClick:action},{option:'Cancel'}],'top-left and hover menu targets share the exact item-instance name');
    assert.equal(plugin.transformMenuEntries([{option:'Use',target:'Knife -> Abyssal whip'}],menuContext)[0].target,'Knife -> '+richName,'using an item or spell retains its selected source');
    assert.equal(plugin.transformMenuEntries([{option:'Wield',target:'Abyssal whip'}],{...menuContext,childIndex:1})[0].target,'<col=ffffff>Abyssal whip</col>','normal copies sharing the base stay white');
    for(const group of [INVENTORY,BANKSIDE,EQUIPMENT,BANKMAIN,TRADEMAIN]){
        const itemWidget:any={uid:group<<16,childIndex:0,itemId:4151,opBase:richName,actions:['Wield'],flags:-1};
        const nativeMenu=deriveMenuEntriesForWidget(itemWidget,false,()=>-1);
        assert.equal(nativeMenu.find(entry => entry.option === "Wield")?.target,richName,`interface ${group} preserves mixed rarity colors before native top-left/hover scripts read the menu`);
    }
    plugin.onPluginMessage(new PluginMessage("diablo-items", { scope: "inventory", reset: true,
        entries: [{ slot: 0, itemId: 4151, text: "Rare whip", color: 0x5599ff, category: "rare" }] }));
    const outlines: any[] = [], textures=new Map<string,any>(), deleted:string[]=[];
    const sourcePixels=new Uint8ClampedArray(32*32*4);sourcePixels[(15*32+15)*4+3]=255;
    const source:any={width:32,height:32,getContext:()=>({getImageData:()=>({data:sourcePixels})})};
    const oldDocument=globalThis.document;
    (globalThis as any).document={createElement:()=>({width:0,height:0,getContext(){return{
        createImageData:(w:number,h:number)=>({data:new Uint8ClampedArray(w*h*4)}),
        putImageData:(image:any)=>{(this as any).image=image;},
    };}})};
    const noOp = () => {};
    const oldWindow = globalThis.window;
    (globalThis as any).window ??= { addEventListener: noOp, devicePixelRatio: 1 };
    try {
        const rootUid = 161 << 16 | 73;
        const background = { uid: rootUid + 1, type: 3, x: 0, y: 0, width: 90, height: 70, filled: true, color: 0x111111 };
        const laterWidget = { ...background, uid: rootUid + 2, width: 30, height: 30 };
        const normalCopy = { ...widget, childIndex: 1, x: 50 };
        const root: any = { uid: rootUid, type: 0, x: 0, y: 0, width: 90, height: 70,
            children: [background, widget, normalCopy, laterWidget] };
        const order: string[] = [];
        const renderer: any = new Proxy({
            canvas: { width: 100, height: 100, style: {}, addEventListener: noOp,
                __textureCache: { beginFrame: noOp, endFrame: noOp, getItemIconById: () => "item" } },
            gl: new Proxy({}, { get: () => noOp }), width: 100, height: 100,
            getTexture: (key: string) => textures.get(key),
            createTextureFromCanvas: (key: string, canvas: any) => {
                const texture = { key, canvas };
                textures.set(key, texture);
                return texture;
            },
            deleteTexture: (key: string) => { deleted.push(key); textures.delete(key); },
            drawTexture: (...args: any[]) => {
                if (args[0] === "item") order.push("item");
                else {
                    order.push("rarity outline");
                    outlines.push(args);
                }
            },
            drawRect: (_x: number, _y: number, width: number) => order.push(width === 90 ? "background" : "later widget"),
        }, { get: (obj, key) => (obj as any)[key] ?? noOp });
        const widgetManager: any = {
            validateAllLayouts: noOp, ensureLayout: noOp, getWidgetFlags: () => 0, getWidgetFlagsVersion: () => 0,
            getStaticChildrenByParentUid: () => [], getDynamicChildrenByParent: (w: any) => w.children ?? [],
            interfaceParents: new Map(), groups: new Map(),
        };
        const render = () => renderWidgetTreeGL(renderer, root, {
            widgetManager, spriteIndex: {} as any, visible: new Map(), debug: false, skipTooltip: true,
            fontLoader: () => undefined, hostW: 100, hostH: 100,
            itemIconCanvas: (_id, _qty, outline, shadow, qtyMode) => {
                assert.deepEqual([outline, shadow, qtyMode], [0, 0, 0]);
                return source;
            },
            drawItemSpriteOverlay: plugin.affixOverlay.drawItemSprite,
        });
        render();
        assert.deepEqual(order, ["background", "item", "rarity outline", "item", "later widget"],
            "the idle outline draws over the inventory background, follows the exact copy, and stays below later widgets");
        assert.equal(outlines.length, 1);
        const canvas=outlines[0][0].canvas,rgba=canvas.image.data;
        assert.deepEqual(outlines[0].slice(1),[9,19,34,34]);
        const colored=[...Array(rgba.length/4).keys()].filter(i=>rgba[i*4+3]>0);
        assert.deepEqual(colored,[15*34+16,16*34+15,16*34+17,17*34+16],'one-pixel silhouette outlines omit diagonal corner pixels and the item itself');
        assert.ok(colored.every(i=>rgba[i*4]===0x55&&rgba[i*4+1]===0x99&&rgba[i*4+2]===0xff&&rgba[i*4+3]===166),'sprite edges use rarity color at 65% opacity');

        client.pendingInventoryMovePredictions = [{}];
        plugin.onInventorySlotMove(0, 1);
        outlines.length = 0;
        render();
        const afterDrop = outlines.map((draw) => draw[1]);

        plugin.onInventorySlotMove(1, 0);
        plugin.onPluginMessage(new PluginMessage('diablo-items',{scope:'inventory',move:[0,1],entries:[
            {slot:1,itemId:4151,text:'Rare whip',color:0x5599ff},
        ]}));
        outlines.length = 0;
        render();
        assert.deepEqual(outlines.map(draw => draw[1]), [9], 'the first acknowledgement preserves an already predicted second swap');
        plugin.onPluginMessage(new PluginMessage('diablo-items',{scope:'inventory',move:[1,0],entries:[
            {slot:1,itemId:4151,text:'Rare whip',color:0x5599ff},
        ]}));
        outlines.length = 0;
        render();
        assert.deepEqual(outlines.map(draw => draw[1]), [49], 'a server correction puts the outline back on the authoritative copy');

        client.pendingInventoryMovePredictions = [];
        plugin.onPluginMessage(new PluginMessage('diablo-items',{scope:'bank',reset:true,entries:[
            {slot:1,itemId:4151,text:'Banked whip',color:0xff9900},
        ]}));
        const bankItem = { ...widget, ...icon(BANKMAIN, 12, 1) };
        const plainBankItem = { ...normalCopy, ...icon(BANKMAIN, 12, 0) };
        root.children = [background, bankItem, plainBankItem, laterWidget];
        outlines.length = 0;
        render();
        assert.deepEqual({ afterDrop, bank: outlines.map((draw) => draw[1]) }, { afterDrop: [49], bank: [9] },
            'outlines follow the moved copy before acknowledgement and render on the real bank item');

        plugin.onWidgetDragComplete({ source: bankItem, target: plainBankItem });
        outlines.length = 0;
        render();
        assert.deepEqual(outlines.map(draw => draw[1]), [49], 'the bank outline follows the native swap immediately');
        plugin.onPluginMessage(new PluginMessage('diablo-items',{scope:'bank',reset:true,more:true,entries:[]}));
        assert.equal(plugin.state.entry('bank', 0, 4151)?.color, 0xff9900, 'the first chunk keeps the existing outline visible');
        plugin.onPluginMessage(new PluginMessage('diablo-items',{scope:'bank',entries:[
            {slot:0,itemId:4151,text:'Banked whip',color:0xff9900},
        ]}));
        outlines.length = 0;
        render();
        assert.deepEqual(outlines.map(draw => draw[1]), [49], 'the bank refresh cannot apply the same swap twice');
        plugin.onPluginMessage(new PluginMessage('diablo-items',{scope:'bank',move:[1,0],entries:[]}));
        outlines.length = 0;
        render();
        assert.deepEqual(outlines.map(draw => draw[1]), [49], 'the bank acknowledgement keeps the outline in place');

        client.varManager = { getVarbit: (id: number) => Number(id === BANK_INSERTMODE) };
        const thirdBankItem = { ...bankItem, childIndex: 2 };
        plugin.onWidgetDragComplete({ source: plainBankItem, target: thirdBankItem });
        assert.equal(plugin.state.entry('bank', 2, 4151)?.color, 0xff9900, 'insert mode moves rarity across the whole range');
        assert.equal(plugin.state.entry('bank', 0, 4151), undefined, 'the copy shifted into the old slot remains plain');
    } finally {
        (globalThis as any).document = oldDocument;
        (globalThis as any).window = oldWindow;
    }
    const nativeText: any = { type: 4, text: 'When wearing gear that gives a set bonus...', rawHeight: 60, height: 60, width: 130 };
    const effectsBody: any = { uid: (84 << 16) | 46, children: [nativeText], height: 220 };
    const effects = new EquipmentEffectsPanel(() => ({ getWidgetByUid: () => effectsBody }));
    effects.update(['Brutal whip', '+3 melee strength']);
    assert.match(nativeText.text, /\+3 melee strength/);
    effects.scriptFinished(9229, ['Brutal whip', '+3 melee strength']);
    assert.equal(nativeText.text.match(/Brutal/g).length, 1, "native redraws do not duplicate modifier rows");
    nativeText.text = "Native set healing";
    effects.update(['+3 melee strength']);
    assert.match(nativeText.text, /Native set healing/);
    effects.update([]);assert.equal(nativeText.text, 'Native set healing', "native set effects survive affix removal");
    const { vm, scripts } = createCacheVm();
    const nativeManager = vm.context.widgetManager;
    nativeManager.loadGroup(84);
    const nativeEffectsBody=nativeManager.getWidgetByUid((84<<16)|46)!;
    const refreshNativeEffects=()=>vm.execute(scripts.load(9229),[(84<<16)|46,(84<<16)|47],[],100000);
    refreshNativeEffects();
    const actualEffects=new EquipmentEffectsPanel(()=>nativeManager, vm.context.getTextWidth,
        (id, args) => vm.execute(scripts.load(id), args, [], 100000));
    const nativeEffectsScrollbar = nativeManager.getWidgetByUid((84<<16)|47)!;
    const effectsText = () => nativeEffectsBody.children!.find(w => w?.type === 4)!;
    const nativeEffectsAlignment = effectsText().yPositionMode;
    actualEffects.update(["+2 melee strength"]);
    assert.equal(effectsText().yPositionMode, 0, "a short affix list starts below the effects heading");
    assert.equal(effectsText().y, 0);
    const rows=Array.from({length:30},(_,i)=>`Affix ${i}: +3 melee strength, -8 melee defence`);
    actualEffects.update(rows);
    const nativeEffectsText=nativeEffectsBody.children!.find(w=>w?.type===4)!;
    assert.match(nativeEffectsText.text!,/Affix 29/,'the actual cache effects body receives all affix lines');
    assert.ok(nativeEffectsBody.scrollHeight>nativeEffectsBody.height,'long affix lists extend the native scroll area');
    assert.equal(nativeEffectsScrollbar.hidden, false, "affixes that overflow reveal the native scrollbar");
    assert.equal(nativeEffectsText.heightMode,0,'native relayout uses the full affix content height');
    refreshNativeEffects();actualEffects.scriptFinished(9229,rows);
    const rebuiltEffectsText=nativeEffectsBody.children!.find(w=>w?.type===4)!;
    assert.equal(rebuiltEffectsText.text!.match(/Affix 0:/g)!.length,1,'cache rebuilds retain one copy of each effect');
    vm.context.onScriptFinished = (id: number) => actualEffects.scriptFinished(id, rows);
    vm.execute(scripts.load(3521),[(84<<16)|46,153,(84<<16)|47],[],100000);
    assert.match(nativeEffectsBody.children!.find(w=>w?.type===4)!.text!,/Affix 29/,'the varbit-triggered native refresh must preserve equipped affix effects');
    vm.context.onScriptFinished = undefined;
    actualEffects.update([]);
    assert.equal(nativeEffectsScrollbar.hidden, true, "clearing affixes restores the native scrollbar state");
    assert.equal(effectsText().yPositionMode, nativeEffectsAlignment, "clearing affixes restores native alignment");
    assert.match(nativeEffectsBody.children!.find(w=>w?.type===4)!.text!,/When wearing gear/,'removing affixes restores the actual native placeholder');
    nativeManager.rootInterface = 161;nativeManager.loadGroup(161);
    const nativeRoot = nativeManager.getWidgetByUid((161 << 16) | 37)!;
    Object.assign(nativeRoot, { width: 800, height: 600, rawWidth: 800, rawHeight: 600, onTimer: [4725] });
    nativeManager.updateTimerWidget(nativeRoot);
    const nativeClient: any = { widgetManager: nativeManager, renderer: { canvas: { width: 800, height: 600 } }, inputManager: { mouseX: 700, mouseY: 550 } };
    nativeManager.osrsClient = nativeClient;
    vm.context.varManager.setVarbit(12344, 0);
    vm.execute(scripts.load(4727),[0,(161<<16)|37,7,3],['Wield '+richName],100000);
    const topLeft=nativeRoot.children!.find(w=>w?.fontId===FONT_BOLD_12)!;
    const topLeftBefore={text:topLeft.text,x:topLeft.rawX,y:topLeft.rawY};
    vm.execute(scripts.load(4728), [1, (161 << 16) | 37, 7, 3, 161], ['Wield '+richName], 100000);
    const nativeOptions=nativeRoot.children!.find(w=>w?.text==='+2 options')!;
    const nativeAction=nativeRoot.children!.find(w=>w?.fontId===FONT_PLAIN_12)!;
    Object.assign(nativeAction,{_absX:104,_absY:64,_absWidth:300,_absHeight:14});
    Object.assign(nativeOptions,{_absX:334,_absY:82,_absWidth:70,_absHeight:8});
    Object.assign(topLeft,{_absX:0,_absY:0,_absWidth:400,_absHeight:14});
    const snapshotNative=()=>nativeRoot.children!.filter(Boolean).map(w=>({text:w!.text,font:w!.fontId,type:w!.type,
        x:w!.rawX,y:w!.rawY,w:w!.rawWidth,h:w!.rawHeight,hidden:w!.hidden,transparency:w!.transparency,spriteId:w!.spriteId}));
    const nativeBefore=snapshotNative();
    const children=nativeRoot.children!.filter(Boolean);
    const mainFrame=children[children.indexOf(nativeAction)-3]!;
    const optionFrame=children[children.indexOf(nativeOptions)-3]!;
    const originalHeight=mainFrame.rawHeight!;
    const tabJoin={right:optionFrame.rawX!+optionFrame.rawWidth!-(mainFrame.rawX!+mainFrame.rawWidth!),
        y:optionFrame.rawY!-(mainFrame.rawY!+mainFrame.rawHeight!)};
    client.widgetManager.getActiveTimerWidgets=()=>[nativeRoot];
    client.renderer={canvas:{width:800,height:600}};
    plugin.onPluginMessage(new PluginMessage('diablo-items',{scope:'inventory',reset:true,entries:[
        {slot:0,itemId:4151,category:'magic',text:richName+'<br>+3 melee strength'},
    ]}));
    plugin.onScriptFinished(4728);
    assert.match(nativeAction.text!,/\+3 melee strength/,'affix changes must be injected into the existing native action text widget');
    assert.ok(nativeAction.text!.startsWith('Wield '+richName+'<br>'),'native action and modifier colors share one text widget');
    assert.equal(nativeAction.text!.split('<br>')[1], '<col=a6a6a6>Magic</col>');
    assert.equal(nativeAction.text!.match(/melee strength/g)!.length,1,'repeated injections do not duplicate affix details');
    assert.equal(nativeRoot.children!.length,nativeBefore.length,'injection reuses the native widgets without adding another panel');
    assert.ok(mainFrame.rawHeight!>originalHeight,'the existing native popup frame grows to contain the affix changes');
    assert.deepEqual({right:optionFrame.rawX!+optionFrame.rawWidth!-(mainFrame.rawX!+mainFrame.rawWidth!),
        y:optionFrame.rawY!-(mainFrame.rawY!+mainFrame.rawHeight!)},tabJoin,'the native options tab stays attached to the expanded lower-right edge');
    assert.equal(nativeOptions.text,'+2 options');
    assert.ok(mainFrame.transparency!<=25&&nativeAction.textColor===0xffffff,'the native frame is readable and its uncolored text stays white');
    assert.ok(mainFrame.rawX!>=0&&mainFrame.rawY!>=0&&mainFrame.rawX!+mainFrame.rawWidth!<=800&&optionFrame.rawY!+optionFrame.rawHeight!<=600,'the expanded native popup and tab stay on screen');
    const detailDraws:any[]=[];
    const detailContext:any={renderer:{canvas:client.renderer.canvas,drawRect:(...args:any[])=>detailDraws.push(args)},fontLoader:()=>undefined};
    assert.deepEqual(overlay.draw(detailContext),[],'the injected popup produces no second TooltipOverlay rectangle');
    assert.ok(!nativeOptions.hidden&&!nativeOptions.isHidden);
    assert.deepEqual({text:topLeft.text,x:topLeft.rawX,y:topLeft.rawY},topLeftBefore);
    for(const menuKind of ['client','canvas']){
        client.menuOpen=menuKind==='client';client.renderer.canvas.__ui={menu:{open:menuKind==='canvas'}};
        plugin.affixOverlay.signature();
        assert.ok(nativeAction.hidden&&nativeOptions.hidden,'the plugin hides native hover widgets even when TooltipOverlay skips its sources for a context menu');
        assert.ok(!nativeAction.text!.includes('melee strength'),'opening the context menu clears the injected content');
        assert.deepEqual({text:topLeft.text,x:topLeft.rawX,y:topLeft.rawY},topLeftBefore,'the top-left label remains separate');
    }
    client.menuOpen=false;client.renderer.canvas.__ui.menu.open=false;
    plugin.affixOverlay.signature();
    assert.match(nativeAction.text!,/\+3 melee strength/,'closing the menu restores the injected native hover');
    const interaction = { isDraggingWidget: false, dragSourceWidget: widget, clickedWidget: widget };
    client.getWidgetInteractionState = () => interaction;
    const hoverSignature = plugin.affixOverlay.signature();
    assert.match(nativeAction.text!, /\+3 melee strength/, "an item press remains a hover until the drag begins");
    interaction.isDraggingWidget = true;
    assert.notEqual(plugin.affixOverlay.signature(), hoverSignature, "drag start forces paint to clear the existing native popup");
    assert.equal(plugin.tooltip(), undefined);
    assert.ok(nativeAction.hidden && nativeOptions.hidden, "dragging an item hides the native popup and options tab");
    assert.ok(!topLeft.hidden, "drag suppression only hides the pointer popup");
    interaction.isDraggingWidget = false;
    assert.equal(plugin.affixOverlay.signature(), hoverSignature);
    assert.ok(!nativeAction.hidden && !nativeOptions.hidden);
    assert.match(nativeAction.text!, /\+3 melee strength/, "release resumes the native affix tooltip");
    widget.hidden=true;plugin.affixOverlay.signature();
    assert.deepEqual(snapshotNative(),nativeBefore,'leaving the affixed item restores the native popup geometry, text and visibility');
    widget.hidden=false;
    vm.context.onScriptFinished=(id:number)=>plugin.onScriptFinished(id);
    vm.execute(scripts.load(4728),[1,(161<<16)|37,7,3,161],['Wield '+richName],100000);
    const rebuiltAction=nativeRoot.children!.find(w=>w?.fontId===FONT_PLAIN_12)!;
    assert.equal(rebuiltAction.text!.match(/melee strength/g)!.length,1,'the plugin reinjects once after a real native cache rebuild');

    const worn = new Inventory(14);
    worn.setSlot(3, 4151);
    vm.context.inventories = new Map([[94, worn]]);
    client.widgetManager.getWidgetsForGroup = (group: number) => nativeManager.getWidgetsForGroup(group);
    client.widgetManager.getWidgetByUid = (uid: number) => nativeManager.getWidgetByUid(uid);
    plugin.onPluginMessage(new PluginMessage("diablo-items", {
        scope: "equipment", reset: true,
        entries: [{ slot: 3, itemId: 4151, text: richName + "<br>+3 melee strength" }],
        equipmentEffects: [richName, "+3 melee strength"],
    }));
    for (const [group, component, scriptArg] of [[WORNITEMS, 18, 2775], [EQUIPMENT, 13, 2776]]) {
        nativeManager.loadGroup(group);
        const wornSlot = nativeManager.getWidgetByUid(group << 16 | component)!;
        Object.assign(wornSlot, { x: 10, y: 20, width: 36, height: 36 });
        client.widgetManager.getInputRoots = () => [wornSlot];
        vm.execute(scripts.load(3281), [scriptArg, 1], [], 100000);
        assert.equal(wornSlot.itemId, -1, "the worn action owner is not itself an item sprite");
        const remove = deriveMenuEntriesForWidget(wornSlot, false, () => -1).find(entry => entry.option === "Remove");
        assert.equal(remove?.target, richName, "the native Remove action receives the affixed name from its item sprite");
        client.inputManager.mouseX = 11; // Left edge of Remove, outside the offset item sprite.
        for (const header of [richName, "<col=ff9040>Abyssal whip</col>"]) {
            vm.execute(scripts.load(4728), [1, (161 << 16) | 37, 7, 3, 161], ["Remove " + header], 100000);
            const action = nativeRoot.children!.find(child => child?.fontId === FONT_PLAIN_12)!;
            assert.match(action.text!, /\+3 melee strength/, `equipment interface ${group} injects worn bonuses even if the live Remove label is still vanilla`);
        }
    }
    vm.execute(scripts.load(3521), [(84 << 16) | 46, 153, (84 << 16) | 47], [], 100000);
    assert.match(nativeEffectsBody.children!.find(w => w?.type === 4)!.text!, /\+3 melee strength/, "real equipment scope messages supply the native effects panel");
    const finalAction = nativeRoot.children!.find(w => w?.fontId === FONT_PLAIN_12)!;
    await plugin.stop();
    assert.ok(!finalAction.text!.includes('melee strength'),'stopping the plugin restores native content');
    assert.ok(deleted.length>0,'rarity sprite textures are released when the plugin stops');
    assert.deepEqual(plugin.widgetOverlays(), []);
    assert.equal((widget as any).opBase, "Native whip", "stopping the companion restores the widget's original op base");
    assert.equal((widget as any).dataText, "Original whip label", "stopping the companion restores its original label");
    assert.deepEqual(tooltips.getTooltips(), []);

    nativeRoot.onTimer = undefined;
    nativeManager.updateTimerWidget(nativeRoot);
    nativeClient.renderer.canvas.__clicks = { getHoverTarget: () => ({
        id: `widget:${INVENTORY << 16}`,
        primaryOption: { option: "Wield", target: richName },
        menuOptionsCount: 5,
    }) };
    let nativeStarts = 0;
    nativeClient.runClientScriptWithInts = (id: number, args: number[]) => {
        nativeStarts++;
        vm.execute(scripts.load(id), args, [], 100000);
    };
    const coldHover = new NativeAffixTooltip();
    assert.equal(nativeManager.getActiveTimerWidgets().some((entry: any) => entry.onTimer?.[0] === 4725), false);
    assert.ok(coldHover.inject(nativeClient, richName + "<br>+3 melee strength"),
        "the first affixed hover starts the cache popup when its timer is absent");
    assert.equal(nativeStarts, 1);
    assert.match(nativeRoot.children!.find(child => child?.fontId === FONT_PLAIN_12)!.text!, /\+3 melee strength/);
    assert.ok(coldHover.inject(nativeClient, richName + "<br>+3 melee strength"));
    assert.equal(nativeStarts, 1, "an active native timer handles subsequent hovers");

    const coldChildren = nativeRoot.children!.filter(Boolean);
    const coldAction = coldChildren.find(child => child.fontId === FONT_PLAIN_12)!;
    const coldFrame = coldChildren[coldChildren.indexOf(coldAction) - 3]!;
    const coldOptionsText = coldChildren.find(child => child.fontId === FONT_PLAIN_11 && child.text?.startsWith('+'))!;
    const coldOptions = coldChildren[coldChildren.indexOf(coldOptionsText) - 3]!;
    const item = { x: coldFrame.rawX! + 8, y: coldFrame.rawY! + 8, w: 32, h: 32 };
    const overlapsItem = (widget: typeof coldFrame) => widget.rawX! < item.x + item.w && widget.rawX! + widget.rawWidth! > item.x
        && widget.rawY! < item.y + item.h && widget.rawY! + widget.rawHeight! > item.y;
    assert.ok(overlapsItem(coldFrame), 'the native position would cover this item');
    Object.assign(nativeRoot, { _absX: 5, _absY: 11, _absScaleX: 2, _absScaleY: 2 });
    const screenBounds = {x: item.x * 2 + 5, y: item.y * 2 + 11, w: item.w * 2, h: item.h * 2};
    assert.ok(coldHover.inject(nativeClient, richName + '<br>+3 melee strength', { category: 'set', bounds: screenBounds }));
    assert.equal(coldAction.text!.split('<br>')[1], '<col=a6a6a6>Set</col>');
    assert.deepEqual([coldFrame, coldOptions].map(overlapsItem), [false, false], 'the popup and options tab avoid the item on a scaled gameframe');

    const longHover = [richName, "+3 melee strength", ...Array.from({ length: 12 }, (_, i) => `Set effect ${i + 1}`)].join("<br>");
    nativeRoot.height = 136;
    assert.ok(coldHover.inject(nativeClient, longHover, { category: "set" }));
    assert.match(coldAction.text!, /\+3 melee strength/);
    assert.ok(coldFrame.rawY! >= 0 && coldOptions.rawY! + coldOptions.rawHeight! <= nativeRoot.height,
        "a long tooltip and native options tab fit when the resizable gameframe gets shorter");
    assert.doesNotMatch(coldAction.text!, /Set effect 12/);
    assert.match(coldAction.text!, /\.\.\.$/, "the compact tooltip makes overflow visible");
    nativeRoot.height = 600;
    assert.ok(coldHover.inject(nativeClient, longHover, { category: "set" }));
    assert.match(coldAction.text!, /Set effect 12$/, "growing the gameframe restores the full tooltip");
    console.log("Diablo item hover tests passed");
}
void main();
