/*
 * Ported from elertan's Bronzeman Unleashed (BSD-2-Clause).
 * Copyright (c) 2021, Elertan
 * See LICENSE in this directory.
 */
import { createElement } from "react";
import type { Client } from "@runelite/api/Client";
import { GameState } from "@runelite/api/GameState";
import type {
    ChatMessage,
    ConfigChanged,
    GameStateChanged,
    ItemContainerChanged,
    WidgetLoaded,
} from "@runelite/api/events";
import { CHATBOX, BANKMAIN, GE_OFFERS, POH_BOARD, SHOPMAIN, WILDY_LOOT_CHEST } from "@runelite/api/gameval/InterfaceID";
import { BANK, INV, WORN } from "@runelite/api/gameval/InventoryID";
import {
    BANK_WITHDRAWNOTES,
    CHATBOX_TRANSPARENCY,
    COLLECTION_POH_HOST_BOOK_OPEN,
} from "@runelite/api/gameval/VarbitID";
import type { Widget } from "@runelite/api/widgets/Widget";
import { ConfigManager } from "@runelite/client/config/ConfigManager";
import type { ConfigOf } from "@runelite/client/config/ConfigItem";
import { Plugin, type PluginDescriptor } from "@runelite/client/plugins/Plugin";
import { CLIENT_TOKEN, inject } from "@runelite/client/plugins/PluginInjector";
import { ClientImpl } from "@runelite/impl/ClientImpl";
import { WidgetImpl } from "@runelite/impl/WidgetImpl";
import {
    getCustomModIconCanvas,
    registerLocalModIconRgba,
} from "../../../common/gamemode/GamemodeContentStore";
import { deriveRegionsFromTemplates } from "../../../common/instance/InstanceTypes";
import { ClientState } from "../../ClientState";
import { FONT_BOLD_12, FONT_PLAIN_11 } from "../../../ui/fonts";
import { drawTextGL } from "../../../widgets/components/TextRenderer";
import type { ClientGroundItemStack } from "../../data/ground/GroundItemStore";
import type { MenuActionData } from "../../../ui/menu/menuEvents";
import { MenuOpcode } from "../../../ui/menu/MenuState";
import type { OsrsClient } from "../../OsrsClient";
import type { WidgetOverlay, WidgetOverlayDrawContext } from "../ClientPluginManager";
import type { ItemSpriteDrawContext } from "../../../widgets/gl/widgetsGl/glRenderOpts";
import type { Cs2Vm } from "../../../rs/cs2/Cs2Vm";
import { ItemIconRenderer } from "../../../ui/item/ItemIconRenderer";
import { chatHistory } from "../../../rs/cs2/ChatHistory";
import type { ScriptCallbackEvent } from "../ClientPluginManager";
import { parseEnteredAmount } from "../../widgets/input/enteredAmount";
import { BronzemanUnleashedConfig } from "./BronzemanUnleashedConfig";
import { AUTO_UNLOCKED_ITEM_IDS, EXCLUDED_ITEM_IDS } from "./ExcludedItemIds";
import { canonicalizeItemId, isPlaceholderItem, isTradeableItem, itemName } from "./ItemCatalog";
import {
    BRONZEMAN_CHAT_ICON,
    BRONZEMAN_CHECKMARK_ICON,
    BRONZEMAN_PADLOCK_ICON,
} from "./BronzemanIcons";
import {
    accountKeyFor,
    createDefaultGameRules,
    sanitizeMenuText,
    type BronzemanAccountData,
    type GameRules,
    type ItemLockStatus,
    type StartingCountChecklist,
    type StartingItems,
    type UnlockedItem,
} from "./model";
import {
    createAccountData,
    deleteAccountData,
    loadAccountData,
    saveAccountData,
} from "./storage";
import { BronzemanUnleashedPanel } from "./BronzemanUnleashedPanel";

type ToastPhase = "OPENING" | "SHOWING" | "CLOSING";

type UnlockToast = {
    itemId: number;
    name: string;
    droppedBy?: string;
    phase: ToastPhase;
    phaseUntil: number;
};

const OVERLAY_WIDTH = 250;
const OVERLAY_HEIGHT = 70;
const SWAP_TIME_MS = 350;
const PENDING_WITHDRAW_TICKS = 3;
const INVENTORY_SIZE = 28;

const TRADE_RESTRICTION =
    "You are a Bronzeman with trade restrictions. You stand alone.";
const GROUND_ITEM_TAKE_RESTRICTION =
    "You cannot take this item due to Bronzeman ground item restrictions.";
const GROUND_ITEM_CAST_RESTRICTION =
    "You cannot cast on this ground item due to Bronzeman restrictions.";
const POH_ENTER_RESTRICTION =
    "You cannot enter this Player Owned House due to Bronzeman restrictions.";
const PARTY_BALLOON_RESTRICTION =
    "You cannot burst the Falador Party Room balloons due to Bronzeman restrictions.";
const WITHDRAW_X_RESTRICTION =
    "You cannot use Withdraw-X on locked items due to Bronzeman restrictions.";

const WITHDRAW_X = -2;
const NOT_A_WITHDRAW = -1;

const PVP_LOOT_KEY_RESTRICTION =
    "You cannot take or bank any items from loot keys due to Bronzeman restrictions.";

// Interface child ids (RuneLite InterfaceID).
const BANKMAIN_ITEMS_UID = (BANKMAIN << 16) | 0x0c;
const BANKMAIN_INCINERATOR_CONFIRM_UID = (BANKMAIN << 16) | 0x37;
const SHOPMAIN_ITEMS_UID = (SHOPMAIN << 16) | 0x10;
const CHATBOX_MES_LAYER_SCROLLCONTENTS_UID = (CHATBOX << 16) | 0x35;
const CHATBOX_INPUT_UID = (CHATBOX << 16) | 0x3a;
const POH_BOARD_NAME_UID = (POH_BOARD << 16) | 0x09;
const WILDY_LOOT_CHEST_ITEMS_UID = (WILDY_LOOT_CHEST << 16) | 0x05;
const WILDY_LOOT_CHEST_WITHDRAWBANK_UID = (WILDY_LOOT_CHEST << 16) | 0x2c;
const WILDY_LOOT_CHEST_WITHDRAWINV_UID = (WILDY_LOOT_CHEST << 16) | 0x25;

// Script ids.
const OPEN_AMOUNT_PROMPT_SCRIPT_ID = 108;
const CHATBOX_INPUT_CLOSE_SCRIPT_ID = 138;
const BUILD_CHATBOX_SCRIPT_ID = 216;
const BANKMAIN_SEARCH_REFRESH_SCRIPT_ID = 283;
const BANKMAIN_FINISHBUILDING_SCRIPT_ID = 505;
const GE_SEARCH_BUILD_SCRIPT_ID = 751;
const COLLECTION_LOG_SCRIPT_ID = 4100;

const VARC_MESLAYERMODE = 5;
const VARC_MESLAYERINPUT = 359;
const AMOUNT_PROMPT_MODE = 7;
const AMOUNT_PROMPT_TITLE = "Enter amount:";
const LOCKED_OPACITY = 131;
const CHECKMARK_SIZE = 8;
const COLLECTION_LOG_EXPIRY_TICKS = 12;
const CHAT_ICON_FRAME = 1000;
const PADLOCK_ICON_FRAME = 1002;
const CHECKMARK_ICON_FRAME = 1003;
const ITEM_ICON_FRAME_BASE = 10000;

// Minigame / instance detection (upstream MinigameService).
const LAST_MAN_STANDING_VARBIT = 5314;
const COX_RAID_VARBIT = 5432;
const TOB_VARBIT = 6440;
const BARBARIAN_ASSAULT_VARBIT = 3923;
const INFERNO_REGION = 9043;
const GAUNTLET_REGIONS = new Set([7512, 7768]);
const TOA_REGIONS = new Set([
    13454, 14160, 15698, 15700, 14162, 14164, 15186, 15188, 14674, 14676, 15184, 15696, 14672,
]);
const FIGHT_CAVES_REGIONS = new Set([9294, 9295, 9296, 9550, 9551, 9552, 9806, 9807, 9808]);

const CHAT_MESSAGE_TYPES_WITH_SENDER_ICON = new Set([1, 2, 3, 7, 9, 41, 90, 91]);

let iconsRegistered = false;
function ensureBronzemanIconsRegistered(): void {
    if (iconsRegistered) return;
    iconsRegistered = true;
    registerLocalModIconRgba(
        CHAT_ICON_FRAME,
        BRONZEMAN_CHAT_ICON.width,
        BRONZEMAN_CHAT_ICON.height,
        BRONZEMAN_CHAT_ICON.rgba,
    );
    registerLocalModIconRgba(
        PADLOCK_ICON_FRAME,
        BRONZEMAN_PADLOCK_ICON.width,
        BRONZEMAN_PADLOCK_ICON.height,
        BRONZEMAN_PADLOCK_ICON.rgba,
    );
    registerLocalModIconRgba(
        CHECKMARK_ICON_FRAME,
        BRONZEMAN_CHECKMARK_ICON.width,
        BRONZEMAN_CHECKMARK_ICON.height,
        BRONZEMAN_CHECKMARK_ICON.rgba,
    );
}

/** Upstream TextUtils.sanitizeItemName. */
function sanitizeItemNameKey(name: string | null | undefined): string {
    if (!name) return "";
    return sanitizeMenuText(name)
        .replace(/\s*\(Members\)$/i, "")
        .trim()
        .toLowerCase();
}

/** Upstream TextUtils.sanitizePlayerName. */
function sanitizePlayerName(name: string | null | undefined): string {
    return sanitizeMenuText(name ?? "")
        .replace(/\s*\(level-\d+\)$/i, "")
        .trim()
        .toLowerCase();
}

/** Upstream TextUtils.formatStackSize (compact K/M). */
function compactStackSize(amount: number): string {
    const value = Math.max(0, Math.trunc(amount));
    if (value < 100_000) return String(value);
    if (value < 10_000_000) return `${Math.trunc(value / 1_000)}K`;
    return `${Math.trunc(value / 1_000_000)}M`;
}

function bytesToBase64(bytes: Uint8ClampedArray): string {
    if (typeof Buffer !== "undefined") return Buffer.from(bytes).toString("base64");
    let binary = "";
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
        binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
    }
    return btoa(binary);
}

function withdrawRequested(menuOption: string | null | undefined, bankQuantity: number): number {
    if (!menuOption) return NOT_A_WITHDRAW;
    const option = sanitizeMenuText(menuOption).toLowerCase();
    if (option === "withdraw-all") return bankQuantity;
    if (option === "withdraw-all-but-1") return Math.max(0, bankQuantity - 1);
    if (option === "withdraw-x") return WITHDRAW_X;
    const match = /^withdraw-(\d+)$/.exec(option);
    if (!match) return NOT_A_WITHDRAW;
    const amount = Number(match[1]);
    return Number.isFinite(amount) ? amount : NOT_A_WITHDRAW;
}

function colorTag(argb: number): string {
    return `col=${(argb & 0xffffff).toString(16).padStart(6, "0")}`;
}

function colorOpen(argb: number): string {
    return `<${colorTag(argb)}>`;
}

function formatStackSize(quantity: number): string {
    return Math.max(0, Math.trunc(quantity)).toLocaleString("en-US");
}

function toRgbTuple(argb: number): [number, number, number, number] {
    const a = ((argb >>> 24) & 0xff) / 255;
    const r = ((argb >>> 16) & 0xff) / 255;
    const g = ((argb >>> 8) & 0xff) / 255;
    const b = (argb & 0xff) / 255;
    return [r, g, b, a];
}

function clamp01(value: number): number {
    return value < 0 ? 0 : value > 1 ? 1 : value;
}

/**
 * Bronzeman Unleashed (local solo mode).
 *
 * Unlocks items for the local player as they appear in inventory, worn equipment and (when not
 * locked) the bank, shows the unlock toast and chat message, and enforces the configured
 * no-trade / ground item / POH / party balloon restrictions. Group play and Firebase sync are
 * not part of this port.
 */
export class BronzemanUnleashedPlugin extends Plugin {
    static descriptor: PluginDescriptor = {
        name: "Bronzeman Unleashed (BETA)",
        description: "Redefine your adventure - craft your own rules, earn every unlock, and share the grind with friends.",
        tags: ["bronzeman", "gamemode", "restrict", "trade", "group"],
        configKey: "bronzemanunleashedplugin",
    };

    static config = BronzemanUnleashedConfig;

    private readonly osrsClient: OsrsClient;
    private readonly client: Client;
    private readonly configManager: ConfigManager;
    readonly config: ConfigOf<typeof BronzemanUnleashedConfig>;

    private accountKey = "";
    private data?: BronzemanAccountData;
    private loadedForAccountKey = "";
    private lastLoadedKey = "";
    private version = 0;
    private readonly listeners = new Set<() => void>();

    // Existing-account item locks.
    private bankQuantities = new Map<number, number>();
    private bankSeenSinceOpen = false;
    private readonly pendingWithdraws = new Map<number, number>();
    private lastWithdrawTick = -1;

    // Unlock toast state.
    private readonly toastQueue: Array<{ itemId: number; name: string; droppedBy?: string }> = [];
    private toast?: UnlockToast;

    // Collection log overlay suppression and lock/withdraw state.
    private readonly recentCollectionLogUnlocks = new Map<string, { name: string; tick: number }>();
    private pendingWithdrawLimit = -1;
    private pendingWithdrawLimitItem = -1;
    private destroyedItemId = -1;
    private shopOpen = false;
    private geOffersOpen = false;
    private hasFadedBankItems = false;
    private detachWidgetClosed?: () => void;
    private detachChatHistory?: () => void;
    private readonly itemIconFrames = new Map<number, number>();
    private fallbackItemIconRenderer?: ItemIconRenderer;

    readonly widgetOverlay: WidgetOverlay = {
        signature: () => this.overlaySignature(),
        draw: (context) => this.drawOverlay(context),
        drawBelowWidgets: true,
    };

    readonly shopOverlay: WidgetOverlay = {
        signature: () => this.shopOverlaySignature(),
        draw: (context) => this.drawShopOverlay(context),
    };

    readonly bankOverlay: WidgetOverlay = {
        signature: () => this.bankOverlaySignature(),
        draw: () => [],
        drawItemSprite: (context) => this.drawBankItemOverlay(context),
    };

    constructor(osrsClient?: OsrsClient, client?: Client, configManager?: ConfigManager) {
        super();
        ensureBronzemanIconsRegistered();
        this.osrsClient = osrsClient ?? inject<OsrsClient>(CLIENT_TOKEN);
        this.client = client ?? new ClientImpl(this.osrsClient);
        this.configManager = configManager ?? inject(ConfigManager);
        this.config = this.configManager.getConfig(BronzemanUnleashedConfig);
    }

    protected override async startUp(): Promise<void> {
        this.attachClientListeners();
        this.loadForCurrentPlayer(false);
        this.manageChatboxIcon(false);
    }

    protected override async shutDown(): Promise<void> {
        this.manageChatboxIcon(true);
        this.detachChatHistory?.();
        this.detachChatHistory = undefined;
        this.detachWidgetClosed?.();
        this.detachWidgetClosed = undefined;
        this.resetBankFade();
        this.toastQueue.length = 0;
        this.toast = undefined;
        this.pendingWithdraws.clear();
        this.bankQuantities.clear();
        this.bankSeenSinceOpen = false;
        this.recentCollectionLogUnlocks.clear();
        this.pendingWithdrawLimit = -1;
        this.pendingWithdrawLimitItem = -1;
        this.destroyedItemId = -1;
        this.shopOpen = false;
        this.geOffersOpen = false;
        this.loadedForAccountKey = "";
        this.accountKey = "";
        this.data = undefined;
        this.notify();
    }

    private attachClientListeners(): void {
        const wm = this.osrsClient.widgetManager;
        if (wm?.interfaceClosedListeners && !this.detachWidgetClosed) {
            const listener = (groupId: number) => this.onWidgetGroupClosed(groupId);
            wm.interfaceClosedListeners.add(listener);
            this.detachWidgetClosed = () => wm.interfaceClosedListeners.delete(listener);
        }
        if (!this.detachChatHistory) {
            const listener = (message: { type: number; from: string }) => {
                if (!this.data || !this.config.useBronzemanIconOnNames()) return;
                if (!CHAT_MESSAGE_TYPES_WITH_SENDER_ICON.has(message.type | 0)) return;
                const self = sanitizePlayerName(this.getAccountName());
                if (!self || sanitizePlayerName(message.from) !== self) return;
                const tag = `<img=${CHAT_ICON_FRAME}>`;
                if (!message.from.startsWith(tag)) message.from = `${tag}${message.from}`;
            };
            chatHistory.beforeInsertListeners.add(listener);
            this.detachChatHistory = () => chatHistory.beforeInsertListeners.delete(listener);
        }
    }

    private onWidgetGroupClosed(groupId: number): void {
        if (groupId === SHOPMAIN) this.shopOpen = false;
        if (groupId === GE_OFFERS) this.geOffersOpen = false;
        if (groupId === BANKMAIN) {
            this.bankSeenSinceOpen = false;
            this.destroyedItemId = -1;
            this.pendingWithdraws.clear();
            this.clearPendingWithdrawLimit();
            this.resetBankFade();
        }
    }

    private clearPendingWithdrawLimit(): void {
        this.pendingWithdrawLimit = -1;
        this.pendingWithdrawLimitItem = -1;
    }

    renderConfigurationPanel(): ReturnType<typeof createElement> {
        return createElement(BronzemanUnleashedPanel, { plugin: this });
    }

    // ----- Panel / integration API ---------------------------------------------------------

    readonly subscribe = (listener: () => void): (() => void) => {
        this.listeners.add(listener);
        return () => this.listeners.delete(listener);
    };

    readonly getVersion = (): number => this.version;

    private notify(): void {
        this.version++;
        for (const listener of [...this.listeners]) {
            try {
                listener();
            } catch (error) {
                console.error("[BronzemanUnleashed] panel listener failed", error);
            }
        }
    }

    getAccountName(): string {
        const name = this.client.getLocalPlayer()?.getName() ?? this.osrsClient.localPlayerName ?? "";
        return name.trim();
    }

    getAccountKey(): string {
        return this.accountKey;
    }

    isActive(): boolean {
        return !!this.data;
    }

    getGameRules(): GameRules {
        return this.data?.gameRules ?? createDefaultGameRules();
    }

    getConfiguration(): BronzemanAccountData["configuration"] | undefined {
        return this.data?.configuration;
    }

    getUnlockedItems(): UnlockedItem[] {
        if (!this.data) return [];
        return Object.values(this.data.unlockedItems).sort((a, b) => a.name.localeCompare(b.name) || a.id - b.id);
    }

    getItemLockStatus(): ItemLockStatus {
        if (!this.data || this.data.configuration.startMode !== "EXISTING_ACCOUNT") return "OFF";
        return this.data.startingItems ? "COUNTED" : "NOT_COUNTED";
    }

    isLockingItems(): boolean {
        return this.getItemLockStatus() !== "OFF";
    }

    canUnlock(): boolean {
        return !!this.data && this.getItemLockStatus() !== "NOT_COUNTED";
    }

    startingQuantity(itemId: number): number {
        if (!this.data?.startingItems) return 0;
        return this.data.startingItems.quantities[String(canonicalizeItemId(itemId, this.osrsClient))] ?? 0;
    }

    withdrawRoom(itemId: number): number {
        if (!this.data || this.getItemLockStatus() !== "COUNTED") return Number.MAX_SAFE_INTEGER;
        const canonical = canonicalizeItemId(itemId, this.osrsClient);
        const room = Math.max(0, (this.bankQuantities.get(canonical) ?? 0) - this.startingQuantity(canonical));
        return Math.max(0, room - (this.pendingWithdraws.get(canonical) ?? 0));
    }

    setupAccount(startMode: "NEW_ACCOUNT" | "EXISTING_ACCOUNT"): boolean {
        const name = this.getAccountName();
        const key = accountKeyFor(name);
        if (!key) return false;
        this.accountKey = key;
        this.data = createAccountData(startMode);
        saveAccountData(name, this.data);
        this.loadedForAccountKey = key;
        this.lastLoadedKey = "";
        this.bankQuantities.clear();
        this.bankSeenSinceOpen = false;
        this.pendingWithdraws.clear();
        this.clearPendingWithdrawLimit();
        this.destroyedItemId = -1;
        this.recentCollectionLogUnlocks.clear();
        this.notify();
        if (startMode === "NEW_ACCOUNT") {
            this.sendHighlightedMessage("Bronzeman is active! ", "Every item you get from now on counts.");
            this.scanItemContainers(true);
        }
        return true;
    }

    resetAccount(): boolean {
        const name = this.getAccountName();
        const key = accountKeyFor(name);
        if (!key) return false;
        deleteAccountData(name);
        this.data = undefined;
        this.accountKey = "";
        this.loadedForAccountKey = "";
        this.lastLoadedKey = "";
        this.toastQueue.length = 0;
        this.toast = undefined;
        this.bankQuantities.clear();
        this.bankSeenSinceOpen = false;
        this.pendingWithdraws.clear();
        this.clearPendingWithdrawLimit();
        this.destroyedItemId = -1;
        this.recentCollectionLogUnlocks.clear();
        this.resetBankFade();
        this.manageChatboxIcon(false);
        this.notify();
        return true;
    }

    setRule<K extends keyof GameRules>(key: K, value: GameRules[K]): void {
        if (!this.data) return;
        this.data.gameRules[key] = value;
        saveAccountData(this.getAccountName(), this.data);
        this.notify();
    }

    isItemUnlocked(initialItemId: number): boolean {
        if (!this.data || initialItemId <= 1) return false;
        const canonical = canonicalizeItemId(initialItemId, this.osrsClient);
        if (AUTO_UNLOCKED_ITEM_IDS.has(canonical)) return true;
        return Object.prototype.hasOwnProperty.call(this.data.unlockedItems, String(canonical));
    }

    /**
     * Upstream ItemUnlockService.unlockItem: checks exclusion, placeholders, canonicalisation,
     * the tradeable-only rule and the existing-account lock before adding the unlock.
     */
    tryUnlockItem(initialItemId: number, droppedByNPCId?: number): boolean {
        if (!this.data || initialItemId <= 1 || !this.canUnlock()) return false;
        // Upstream disables unlocks while in Last Man Standing.
        if (this.isPlayingLastManStanding()) return false;
        if (EXCLUDED_ITEM_IDS.has(initialItemId)) return false;
        if (isPlaceholderItem(initialItemId, this.osrsClient)) return false;

        const itemId = canonicalizeItemId(initialItemId, this.osrsClient);
        if (this.isItemUnlocked(itemId)) return false;
        if (this.data.gameRules.onlyForTradeableItems && !isTradeableItem(itemId, this.osrsClient)) return false;

        const item: UnlockedItem = {
            id: itemId,
            name: itemName(itemId, this.osrsClient),
            acquiredBy: this.accountKey,
            acquiredAt: new Date().toISOString(),
            droppedByNPCId: droppedByNPCId ?? null,
            manual: false,
            note: null,
        };
        return this.addUnlockedItem(item);
    }

    /** Upstream ItemUnlockService.manualUnlockItem. Must be enabled in the game rules. */
    manualUnlockItem(initialItemId: number, note?: string): void {
        if (!this.data) throw new Error("Bronzeman is not set up for this account.");
        if (!this.data.gameRules.allowManualUnlocks) {
            throw new Error("Manual unlocks are disabled in the game rules.");
        }
        if (!(initialItemId > 1)) throw new Error("Item id must be greater than 1.");
        if (EXCLUDED_ITEM_IDS.has(initialItemId)) throw new Error("Item can not be unlocked.");
        if (isPlaceholderItem(initialItemId, this.osrsClient)) throw new Error("Item is a placeholder.");
        const itemId = canonicalizeItemId(initialItemId, this.osrsClient);
        if (this.isItemUnlocked(itemId)) throw new Error("Item is already unlocked.");

        const trimmedNote = note?.trim();
        const item: UnlockedItem = {
            id: itemId,
            name: itemName(itemId, this.osrsClient),
            acquiredBy: this.accountKey,
            acquiredAt: new Date().toISOString(),
            droppedByNPCId: null,
            manual: true,
            note: trimmedNote ? trimmedNote : null,
        };
        this.addUnlockedItem(item);
    }

    removeUnlockedItem(initialItemId: number): void {
        if (!this.data) return;
        const itemId = canonicalizeItemId(initialItemId, this.osrsClient);
        const existing = this.data.unlockedItems[String(itemId)];
        if (!existing) return;
        delete this.data.unlockedItems[String(itemId)];
        saveAccountData(this.getAccountName(), this.data);
        this.notify();
        if (this.config.showItemUnlocksInChat()) {
            const iconTag = this.itemIconTag(itemId);
            const iconPart = iconTag
                ? `${colorOpen(this.config.chatHighlightColor())}${iconTag} `
                : "";
            const message =
                `${iconPart}${colorOpen(this.config.chatItemNameColor())}${existing.name}` +
                `${colorOpen(this.config.chatRestrictionColor())} has been removed from unlocked items.`;
            this.addChatMessage(message);
        }
    }

    private addUnlockedItem(item: UnlockedItem): boolean {
        if (!this.data) return false;
        this.data.unlockedItems[String(item.id)] = item;
        saveAccountData(this.getAccountName(), this.data);
        this.notify();
        this.announceUnlock(item);
        return true;
    }

    private announceUnlock(item: UnlockedItem): void {
        const suppressOverlay = this.tryConsumeCollectionLogOverlay(item.name);
        const inMinigame =
            (this.config.hideUnlockOverlayInMinigames() || this.config.hideUnlockChatInMinigames()) &&
            this.isInMinigameOrInstance();
        const showChat = this.config.showItemUnlocksInChat() &&
            !(inMinigame && this.config.hideUnlockChatInMinigames());
        const showOverlay = this.config.showUnlockOverlay() &&
            !suppressOverlay &&
            !(inMinigame && this.config.hideUnlockOverlayInMinigames());
        if (!showChat && !showOverlay) return;

        let droppedBy: string | undefined;
        if (item.droppedByNPCId !== null && item.droppedByNPCId !== undefined) {
            droppedBy = this.client.getNpcDefinition(item.droppedByNPCId)?.getName() ?? `NPC ${item.droppedByNPCId}`;
        }

        if (showChat) {
            const base = this.chatBaseColor();
            let message = `${colorOpen(base)}Unlocked item `;
            const iconTag = this.itemIconTag(item.id);
            if (iconTag) message += `${colorOpen(this.config.chatHighlightColor())}${iconTag} `;
            message += this.colored(this.config.chatItemNameColor(), item.name);
            if (item.manual) {
                const note = item.note ? `: ${item.note}` : "";
                message += `${colorOpen(base)} (manual${note})`;
            }
            if (droppedBy) {
                message += `${colorOpen(base)} (drop from `;
                message += this.colored(this.config.chatNPCNameColor(), droppedBy);
                message += `${colorOpen(base)})`;
            }
            this.addChatMessage(message);
        }

        if (showOverlay) {
            this.enqueueToast({ itemId: item.id, name: item.name, droppedBy });
        }
    }

    private colored(color: number, text: string): string {
        const base = this.chatBaseColor();
        return `<${colorTag(color)}>${text}${colorOpen(base)}`;
    }

    private chatBaseColor(): number {
        if (!this.config.useChatColor()) return 0xffffffff;
        const transparent = this.client.getVarbitValue(CHATBOX_TRANSPARENCY) === 1;
        return transparent ? this.config.chatColorTransparent() : this.config.chatColorOpaque();
    }

    private addChatMessage(message: string): void {
        let text = message;
        if (this.config.useBronzemanIconOnMessages()) {
            text = `${colorOpen(this.chatBaseColor())}<img=${CHAT_ICON_FRAME}> ${text}`;
        }
        this.osrsClient.addGameMessage(text);
    }

    private sendRestrictionMessage(text: string): void {
        this.addChatMessage(`${colorOpen(this.config.chatRestrictionColor())}${text}`);
    }

    private sendHighlightedMessage(headline: string, detail: string): void {
        this.addChatMessage(
            `${colorOpen(this.config.chatHighlightColor())}${headline}${colorOpen(this.chatBaseColor())}${detail}`,
        );
    }

    private sendItemRestrictionMessage(itemId: number, before: string, after: string): void {
        const canonical = canonicalizeItemId(itemId, this.osrsClient);
        const name = itemName(canonical, this.osrsClient);
        const base = colorOpen(this.chatBaseColor());
        const restriction = colorOpen(this.config.chatRestrictionColor());
        const iconTag = this.itemIconTag(canonical);
        const iconPart = iconTag
            ? `${colorOpen(this.config.chatHighlightColor())}${iconTag} ${base}`
            : "";
        this.addChatMessage(
            `${restriction}${before}${iconPart}${this.colored(this.config.chatItemNameColor(), name)}${restriction}${after}`,
        );
    }

    // ----- Minigame / collection log / chat icons ---------------------------------------

    private isPlayingLastManStanding(): boolean {
        return this.client.getVarbitValue(LAST_MAN_STANDING_VARBIT) === 1;
    }

    /** Upstream MinigameService.isInMinigameOrInstance. */
    private isInMinigameOrInstance(): boolean {
        if (this.isPlayingLastManStanding()) return true;
        if (this.client.getVarbitValue(COX_RAID_VARBIT) > 0) return true;
        if (this.client.getVarbitValue(TOB_VARBIT) > 0) return true;
        if (this.client.getVarbitValue(BARBARIAN_ASSAULT_VARBIT) > 0) return true;
        const regions = new Set<number>();
        try {
            if (ClientState.inInstance && ClientState.instanceTemplateChunks) {
                for (const region of deriveRegionsFromTemplates(ClientState.instanceTemplateChunks)) {
                    regions.add(region | 0);
                }
            }
        } catch {}
        const location = this.client.getLocalPlayer()?.getWorldLocation();
        if (location) {
            regions.add(((location.getX() >> 6) << 8) | (location.getY() >> 6));
        }
        for (const region of regions) {
            if (
                region === INFERNO_REGION ||
                GAUNTLET_REGIONS.has(region) ||
                TOA_REGIONS.has(region) ||
                FIGHT_CAVES_REGIONS.has(region)
            ) {
                return true;
            }
        }
        return false;
    }

    onChatMessage(event: ChatMessage): void {
        const type = event.getType() | 0;
        if (type !== 0 && type !== 105) return;
        const match = /New item added to your collection log: (.+)/.exec(event.getMessage() ?? "");
        if (!match) return;
        const rawName = match[1].trim();
        const key = sanitizeItemNameKey(rawName);
        if (!key) return;
        this.recentCollectionLogUnlocks.set(key, { name: rawName, tick: this.client.getTickCount() });
    }

    private tryConsumeCollectionLogOverlay(itemName: string): boolean {
        const key = sanitizeItemNameKey(itemName);
        if (!key) return false;
        return this.recentCollectionLogUnlocks.delete(key);
    }

    private expireCollectionLogUnlocks(): void {
        if (this.recentCollectionLogUnlocks.size === 0) return;
        const tick = this.client.getTickCount();
        for (const [key, entry] of [...this.recentCollectionLogUnlocks]) {
            if (tick - entry.tick > COLLECTION_LOG_EXPIRY_TICKS) this.recentCollectionLogUnlocks.delete(key);
        }
    }

    private getItemIconCanvas(itemId: number): HTMLCanvasElement | undefined {
        try {
            const rendererHost = (this.osrsClient as unknown as { renderer?: any }).renderer;
            const existing = rendererHost?.itemIconRenderer;
            if (existing?.renderToCanvas) {
                return existing.renderToCanvas(itemId, 1, { outline: 1, shadow: 0, quantityMode: 0 });
            }
            const osrs: any = this.osrsClient;
            if (osrs.objTypeLoader && osrs.modelLoader && osrs.textureLoader) {
                if (!this.fallbackItemIconRenderer) {
                    this.fallbackItemIconRenderer = new ItemIconRenderer(
                        osrs.objTypeLoader,
                        osrs.modelLoader,
                        osrs.textureLoader,
                        osrs.cacheSystem,
                    );
                }
                return this.fallbackItemIconRenderer.renderToCanvas(
                    itemId,
                    1,
                    { outline: 1, shadow: 0, quantityMode: 0 },
                );
            }
        } catch {}
        return undefined;
    }

    private resizeIconRgba(canvas: HTMLCanvasElement, width: number, height: number): Uint8ClampedArray | undefined {
        if (typeof document === "undefined") return undefined;
        try {
            const out = document.createElement("canvas");
            out.width = width;
            out.height = height;
            const ctx = out.getContext("2d") as CanvasRenderingContext2D | null;
            if (!ctx) return undefined;
            ctx.imageSmoothingEnabled = false;
            ctx.drawImage(canvas, 0, 0, width, height);
            return ctx.getImageData(0, 0, width, height).data;
        } catch {
            return undefined;
        }
    }

    private registerItemIconFrame(itemId: number): number | undefined {
        const cached = this.itemIconFrames.get(itemId);
        if (cached !== undefined) return cached;
        const canvas = this.getItemIconCanvas(itemId);
        if (!canvas) return undefined;
        const rgba = this.resizeIconRgba(canvas, 14, 14);
        if (!rgba) return undefined;
        const frame = ITEM_ICON_FRAME_BASE + (itemId & 0xffff);
        if (!registerLocalModIconRgba(frame, 14, 14, bytesToBase64(rgba))) return undefined;
        this.itemIconFrames.set(itemId, frame);
        return frame;
    }

    private itemIconTag(itemId: number): string {
        if (!this.config.useItemIconsInChat()) return "";
        const canonical = canonicalizeItemId(itemId, this.osrsClient);
        const frame = this.registerItemIconFrame(canonical);
        return frame === undefined ? "" : `<img=${frame}>`;
    }

    private manageChatboxIcon(isShuttingDown: boolean): void {
        const wm: any = (this.osrsClient as any).widgetManager;
        const node = wm?.getWidgetByUid?.(CHATBOX_INPUT_UID);
        if (!node) return;
        const tag = `<img=${CHAT_ICON_FRAME}>`;
        const current = String(node.text ?? "");
        const stripped = current.split(tag).join("");
        const shouldShow = !isShuttingDown && !!this.data && this.config.useBronzemanIconOnNames();
        const next = shouldShow ? tag + stripped : stripped;
        if (next === current) return;
        node.text = next;
        try {
            wm.invalidateWidget?.(node);
            wm.invalidateWidgetRender?.(node);
        } catch {}
    }

    // ----- Login / loading ----------------------------------------------------------------

    private loadForCurrentPlayer(announce: boolean): void {
        const name = this.getAccountName();
        const key = accountKeyFor(name);
        if (!key) return;
        if (this.loadedForAccountKey === key && this.accountKey === key) return;
        this.accountKey = key;
        this.loadedForAccountKey = key;
        const loaded = loadAccountData(name);
        this.data = loaded;
        this.bankQuantities.clear();
        this.bankSeenSinceOpen = false;
        this.pendingWithdraws.clear();
        this.clearPendingWithdrawLimit();
        this.destroyedItemId = -1;
        this.recentCollectionLogUnlocks.clear();
        if (loaded) {
            if (announce || this.lastLoadedKey !== key) {
                this.lastLoadedKey = key;
                this.addChatMessage(
                    `${colorOpen(this.chatBaseColor())}Loaded with ${Object.keys(loaded.unlockedItems).length} unlocked items.`,
                );
            }
            this.scanItemContainers(loaded.configuration.startMode === "EXISTING_ACCOUNT" && !loaded.startingItems ? false : true);
        }
        this.notify();
    }

    onGameStateChanged(event: GameStateChanged): void {
        if (!this.isStarted()) return;
        const state = event.getGameState();
        if (state === GameState.LOGIN_SCREEN || state === GameState.HOPPING) {
            this.bankQuantities.clear();
            this.bankSeenSinceOpen = false;
            this.pendingWithdraws.clear();
            this.clearPendingWithdrawLimit();
            this.destroyedItemId = -1;
            if (state === GameState.LOGIN_SCREEN) {
                this.recentCollectionLogUnlocks.clear();
                this.shopOpen = false;
                this.geOffersOpen = false;
            }
            this.resetBankFade();
            this.manageChatboxIcon(true);
            this.toastQueue.length = 0;
            this.toast = undefined;
            this.loadedForAccountKey = "";
            this.data = undefined;
            this.accountKey = "";
            this.notify();
            return;
        }
        if (state === GameState.LOGGED_IN) {
            this.attachClientListeners();
            this.loadForCurrentPlayer(true);
            this.scanItemContainers(this.canUnlock());
            this.manageChatboxIcon(false);
        }
    }

    onGameTick(): void {
        if (!this.isStarted()) return;
        const name = this.getAccountName();
        if (name && this.loadedForAccountKey !== accountKeyFor(name)) {
            this.loadForCurrentPlayer(true);
        }
        if (this.pendingWithdraws.size > 0) {
            const tick = this.client.getTickCount();
            if (tick - this.lastWithdrawTick > PENDING_WITHDRAW_TICKS) this.pendingWithdraws.clear();
        }
        this.expireCollectionLogUnlocks();
        this.manageChatboxIcon(false);
        const now = this.now();
        this.advanceToast(now);
    }

    onConfigChanged(event: ConfigChanged): void {
        if (event.getGroup() !== BronzemanUnleashedConfig.group) return;
        if (event.getKey() === "useBronzemanIconOnNames") this.manageChatboxIcon(false);
        this.notify();
    }

    onWidgetLoaded(event: WidgetLoaded): void {
        const groupId = event.getGroupId() | 0;
        if (groupId === SHOPMAIN) this.shopOpen = true;
        if (groupId === GE_OFFERS) this.geOffersOpen = true;
    }

    onScriptCallback(event: ScriptCallbackEvent): void {
        if (event.eventName === "setChatboxInput") this.manageChatboxIcon(false);
    }

    onScriptPreFired(
        scriptId: number,
        vm?: Cs2Vm,
        intArgs?: readonly number[],
        objectArgs?: readonly any[],
    ): void {
        if (!this.isStarted()) return;
        if (scriptId === OPEN_AMOUNT_PROMPT_SCRIPT_ID && this.pendingWithdrawLimit >= 0) {
            this.rewriteAmountPromptTitle(vm, objectArgs);
            return;
        }
        if (
            scriptId === COLLECTION_LOG_SCRIPT_ID &&
            this.getVarbitSafe(COLLECTION_POH_HOST_BOOK_OPEN) !== 1 &&
            this.data &&
            !this.isLockingItems() &&
            this.canUnlock()
        ) {
            let itemId = -1;
            if (intArgs && intArgs.length > 0) {
                itemId = intArgs.find((value) => (value | 0) > 1) ?? -1;
            } else if (vm && vm.intStackSize > 0) {
                itemId = vm.intStack[vm.intStackSize - 1] | 0;
            }
            if (itemId > 1) this.tryUnlockItem(itemId);
        }
    }

    onScriptFinished(scriptId: number): void {
        if (!this.isStarted()) return;
        if (scriptId === BANKMAIN_FINISHBUILDING_SCRIPT_ID || scriptId === BANKMAIN_SEARCH_REFRESH_SCRIPT_ID) {
            this.applyBankFade();
            return;
        }
        if (scriptId === BUILD_CHATBOX_SCRIPT_ID) {
            this.manageChatboxIcon(false);
            return;
        }
        if (scriptId === GE_SEARCH_BUILD_SCRIPT_ID) {
            this.dimLockedGrandExchangeSearchResults();
        }
    }

    handleChatboxPromptKey(event: {
        mode: number;
        keyTyped: number;
        keyPressed: number;
        text: string;
    }): boolean {
        if (!this.isStarted() || this.pendingWithdrawLimit < 0) return false;
        if (event.mode !== AMOUNT_PROMPT_MODE || event.keyTyped !== 84) return false;
        const typed = parseEnteredAmount(event.text);
        if (!(typed > this.pendingWithdrawLimit)) return false;
        const itemId = this.pendingWithdrawLimitItem;
        const room = this.pendingWithdrawLimit;
        this.clearPendingWithdrawLimit();
        try {
            this.client.runScript(CHATBOX_INPUT_CLOSE_SCRIPT_ID);
        } catch {}
        if (itemId > 1) this.sendWithdrawXTypedBlockedMessage(itemId, typed, room);
        return true;
    }

    private rewriteAmountPromptTitle(vm?: Cs2Vm, objectArgs?: readonly any[]): void {
        const newTitle = `Enter amount (max ${this.pendingWithdrawLimit}):`;
        try {
            if (objectArgs) {
                const args = objectArgs as any[];
                for (let i = 0; i < Math.min(args.length, 3); i++) {
                    if (args[i] === AMOUNT_PROMPT_TITLE) {
                        args[i] = newTitle;
                        return;
                    }
                }
            }
            if (vm) {
                for (let i = vm.stringStackSize - 1; i >= Math.max(0, vm.stringStackSize - 4); i--) {
                    if (vm.stringStack[i] === AMOUNT_PROMPT_TITLE) {
                        vm.stringStack[i] = newTitle;
                        return;
                    }
                }
            }
        } catch {}
    }

    private getVarbitSafe(varbitId: number): number {
        try {
            return this.client.getVarbitValue(varbitId) | 0;
        } catch {
            return 0;
        }
    }

    onItemContainerChanged(event: ItemContainerChanged): void {
        if (!this.isStarted()) return;
        const containerId = event.getContainerId();
        const container = event.getItemContainer();
        if (containerId === BANK) {
            this.bankSeenSinceOpen = true;
            this.bankQuantities = this.countCanonical(container.getItems().map((item) => ({ id: item.getId(), quantity: item.getQuantity() })));
            this.pendingWithdraws.clear();
            if (this.destroyedItemId >= 0) this.lowerDestroyedItem();
            if (this.canUnlock() && !this.isLockingItems()) this.unlockFromItems(container.getItems());
            return;
        }
        if (containerId !== INV && containerId !== WORN) return;
        if (!this.canUnlock()) return;
        this.unlockFromItems(container.getItems());
    }

    private scanItemContainers(allowUnlock: boolean): void {
        if (!this.data) return;
        const containers = [INV, WORN];
        if (!this.isLockingItems()) containers.push(BANK);
        for (const containerId of containers) {
            const container = this.client.getItemContainer(containerId);
            if (!container) continue;
            const items = container.getItems();
            if (containerId === BANK) {
                this.bankSeenSinceOpen = true;
                this.bankQuantities = this.countCanonical(items.map((item) => ({ id: item.getId(), quantity: item.getQuantity() })));
            }
            if (allowUnlock && this.canUnlock()) this.unlockFromItems(items);
        }
    }

    private unlockFromItems(items: ReadonlyArray<{ getId(): number; getQuantity(): number }>): void {
        for (const item of items) {
            const id = item.getId();
            const quantity = item.getQuantity();
            if (id <= 1 || quantity <= 0) continue;
            if (this.isItemUnlocked(id)) continue;
            this.tryUnlockItem(id);
        }
    }

    private countCanonical(items: ReadonlyArray<{ id: number; quantity: number }>): Map<number, number> {
        const result = new Map<number, number>();
        for (const item of items) {
            if (item.id <= 1 || item.quantity <= 0) continue;
            const canonical = canonicalizeItemId(item.id, this.osrsClient);
            result.set(canonical, (result.get(canonical) ?? 0) + item.quantity);
        }
        return result;
    }

    // ----- Existing-account counting ------------------------------------------------------

    getChecklist(): StartingCountChecklist {
        const bank = this.client.getItemContainer(BANK);
        const bankItems = bank ? this.countCanonical(bank.getItems().map((item) => ({ id: item.getId(), quantity: item.getQuantity() }))) : new Map<number, number>();
        const inventory = this.client.getItemContainer(INV);
        const equipment = this.client.getItemContainer(WORN);
        const isEmpty = (container: ReturnType<Client["getItemContainer"]>) =>
            !container || container.getItems().every((item) => item.getId() <= 1 || item.getQuantity() <= 0);
        const bankOpen = !!bank && this.bankSeenSinceOpen;
        const inventoryEmpty = isEmpty(inventory);
        const equipmentEmpty = isEmpty(equipment);
        return {
            bankOpen,
            inventoryEmpty,
            equipmentEmpty,
            bankItems: bankItems.size,
            coins: bankItems.get(995) ?? 0,
            complete: bankOpen && inventoryEmpty && equipmentEmpty,
        };
    }

    countStartingItems(): void {
        if (!this.data) throw new Error("Bronzeman is not set up for this account.");
        if (this.data.configuration.startMode !== "EXISTING_ACCOUNT") {
            throw new Error("Only an existing account has starting items to count.");
        }
        if (this.data.startingItems) throw new Error("Your items are already counted.");
        const checklist = this.getChecklist();
        if (!checklist.complete) throw new Error("The checklist is not complete.");

        const bank = this.client.getItemContainer(BANK);
        if (!bank) throw new Error("The checklist is not complete.");
        const quantities = this.countCanonical(bank.getItems().map((item) => ({ id: item.getId(), quantity: item.getQuantity() })));
        const entries: Record<string, number> = {};
        for (const [id, quantity] of quantities) {
            if (quantity > 0) entries[String(id)] = quantity;
        }
        const startingItems: StartingItems = {
            countedAt: new Date().toISOString(),
            quantities: entries,
        };
        this.data.startingItems = startingItems;
        this.bankQuantities = quantities;
        saveAccountData(this.getAccountName(), this.data);
        this.notify();
        this.sendHighlightedMessage(
            "Bronzeman is active! ",
            `${formatStackSize(Object.keys(entries).length)} items you already owned are locked in your bank. Everything you get from now on counts.`,
        );
        this.scanItemContainers(true);
        this.applyBankFade();
    }

    /** After an incinerator destroy, locked quantity is at most what is left in the bank. */
    private lowerDestroyedItem(): void {
        if (this.destroyedItemId < 0 || !this.data?.startingItems) return;
        const itemId = this.destroyedItemId;
        const key = String(itemId);
        const current = this.data.startingItems.quantities[key] ?? 0;
        const bankQuantity = this.bankQuantities.get(itemId) ?? 0;
        if (!(bankQuantity < current)) return;
        if (bankQuantity <= 0) delete this.data.startingItems.quantities[key];
        else this.data.startingItems.quantities[key] = bankQuantity;
        this.destroyedItemId = -1;
        saveAccountData(this.getAccountName(), this.data);
        this.notify();
    }

    // ----- Menu restrictions --------------------------------------------------------------

    onMenuOptionClicked(action: MenuActionData): boolean {
        if (!this.isStarted() || !this.data) return false;
        // Any new click ends a pending Withdraw-X prompt limit.
        this.clearPendingWithdrawLimit();
        this.handleIncineratorClick(action);

        if (this.enforceGroundItemRestriction(action)) return true;
        if (this.enforceTradeRestriction(action)) return true;
        if (this.enforcePlayerOwnedHouseRestriction(action)) return true;
        if (this.enforcePartyRoomRestriction(action)) return true;
        if (this.enforcePlayerVersusPlayerLootRestriction(action)) return true;
        if (this.enforceItemLockRestriction(action)) return true;
        return false;
    }

    private widgetById(uid: number): Widget | null {
        const clientAny = this.client as unknown as { getWidget?: (id: number) => Widget | null };
        if (typeof clientAny.getWidget === "function") {
            try {
                const widget = clientAny.getWidget(uid);
                if (widget) return widget;
            } catch {}
        }
        const wm: any = (this.osrsClient as any).widgetManager;
        const node = wm?.getWidgetByUid?.(uid | 0);
        return node ? new WidgetImpl(wm, node) : null;
    }

    private canonicalWidgetId(uid: number): number {
        const raw = uid | 0;
        const wm: any = (this.osrsClient as any).widgetManager;
        const node = wm?.getWidgetByUid?.(raw);
        if (node) {
            if (typeof node.fileId === "number" && node.fileId >= 0) return raw;
            if (typeof node.parentUid === "number" && (node.parentUid | 0) > 0) return node.parentUid | 0;
        }
        return raw;
    }

    private findWidgetItemId(widget: Widget): number {
        if (!widget) return -1;
        const direct = widget.getItemId();
        if (direct > 1) return direct;
        for (const children of [widget.getStaticChildren(), widget.getDynamicChildren()]) {
            for (const child of children ?? []) {
                const itemId = this.findWidgetItemId(child);
                if (itemId > 1) return itemId;
            }
        }
        return -1;
    }

    private handleIncineratorClick(action: MenuActionData): void {
        if (!this.isLockingItems()) return;
        if (!sanitizeMenuText(action.option).toLowerCase().includes("destroy")) return;
        const confirm = this.widgetById(BANKMAIN_INCINERATOR_CONFIRM_UID);
        if (!confirm || confirm.isHidden()) return;
        try {
            const itemId = this.findWidgetItemId(confirm);
            if (itemId > 1) this.destroyedItemId = canonicalizeItemId(itemId, this.osrsClient);
        } catch {}
    }

    private enforceGroundItemRestriction(action: MenuActionData): boolean {
        const rules = this.data?.gameRules;
        if (!rules?.restrictGroundItems) return false;
        const opcode = action.opcode;
        const isGroundAction = opcode >= MenuOpcode.GroundItemFirstOption && opcode <= MenuOpcode.GroundItemFifthOption;
        const isWidgetTargetOnGround = opcode === MenuOpcode.WidgetTargetOnGroundItem;
        if (!isGroundAction && !isWidgetTargetOnGround) return false;
        const option = sanitizeMenuText(action.option);
        if (option !== "Take" && option !== "Cast") return false;
        const itemId = action.identifier > 1 ? action.identifier : action.itemId;
        if (itemId <= 1) return false;

        const stack = this.findClickedGroundStack(itemId, action.param0, action.param1);
        if (!stack) return false;
        // OWNERSHIP_NONE = 0, OWNERSHIP_SELF = 1, OWNERSHIP_GROUP = 3 are allowed.
        if (stack.ownership === 0 || stack.ownership === 1 || stack.ownership === 3) return false;
        this.sendRestrictionMessage(option === "Cast" ? GROUND_ITEM_CAST_RESTRICTION : GROUND_ITEM_TAKE_RESTRICTION);
        return true;
    }

    private findClickedGroundStack(itemId: number, x: number, y: number): ClientGroundItemStack | undefined {
        const stacks = this.osrsClient.groundItems?.getAllStacks?.() ?? [];
        const matching = stacks.filter((stack) => stack.itemId === itemId);
        if (matching.length === 0) return undefined;
        const exact = matching.find((stack) => stack.tile.x === x && stack.tile.y === y);
        if (exact) return exact;
        // The store keeps world tiles while menu coordinates may be scene-local. Match by level
        // and the nearest tile when the coordinates differ, but only trust it when every candidate
        // has the same ownership.
        const level = this.client.getPlane();
        const sameLevel = matching.filter((stack) => stack.tile.level === level);
        const candidates = sameLevel.length > 0 ? sameLevel : matching;
        const ownership = candidates[0]?.ownership;
        if (ownership !== undefined && candidates.every((stack) => stack.ownership === ownership)) {
            return candidates.reduce((best, stack) => {
                const bestDistance = Math.abs(best.tile.x - x) + Math.abs(best.tile.y - y);
                const distance = Math.abs(stack.tile.x - x) + Math.abs(stack.tile.y - y);
                return distance < bestDistance ? stack : best;
            }, candidates[0]);
        }
        const player = this.client.getLocalPlayer()?.getWorldLocation();
        if (player) {
            const near = candidates.filter((stack) => Math.abs(stack.tile.x - player.getX()) <= 1 && Math.abs(stack.tile.y - player.getY()) <= 1);
            if (near.length > 0 && near.every((stack) => stack.ownership === near[0].ownership)) return near[0];
        }
        return undefined;
    }

    private enforceTradeRestriction(action: MenuActionData): boolean {
        const rules = this.data?.gameRules;
        if (!rules) return false;
        const option = sanitizeMenuText(action.option).toLowerCase();
        if (option === "trade with" && rules.preventTradeOutsideGroup) {
            this.sendRestrictionMessage(TRADE_RESTRICTION);
            return true;
        }
        if (option === "accept trade" && rules.preventTradeLockedItems) {
            this.sendRestrictionMessage(TRADE_RESTRICTION);
            return true;
        }
        return false;
    }

    private enforcePlayerOwnedHouseRestriction(action: MenuActionData): boolean {
        if (!this.data?.gameRules.preventPlayerOwnedHouse) return false;
        const option = sanitizeMenuText(action.option).toLowerCase();
        const target = sanitizeMenuText(action.target).toLowerCase();
        if (option === "friend's house" || option === "friends house") {
            this.sendRestrictionMessage(POH_ENTER_RESTRICTION);
            return true;
        }
        if (option === "enter house") {
            // Look up the clicked row's owner in the POH board name column (upstream behavior).
            try {
                const clicked = this.widgetById(action.param1);
                const names = clicked ? this.widgetById(POH_BOARD_NAME_UID) : null;
                const row = clicked && names ? names.getChild(clicked.getIndex()) : null;
                if (row) {
                    const owner = sanitizePlayerName(row.getText());
                    const self = sanitizePlayerName(this.getAccountName());
                    if (owner && self && owner === self) return false;
                    this.sendRestrictionMessage(POH_ENTER_RESTRICTION);
                    return true;
                }
            } catch {}
            const self = sanitizePlayerName(this.getAccountName());
            if (self && sanitizeMenuText(target).toLowerCase().includes(self)) return false;
            this.sendRestrictionMessage(POH_ENTER_RESTRICTION);
            return true;
        }
        const clicked = this.widgetById(action.param1);
        const widgetText = clicked ? sanitizeMenuText(clicked.getText()).toLowerCase() : "";
        if (
            (action.opcode === MenuOpcode.WidgetContinue && widgetText === "go to a friend's house") ||
            target.includes("go to a friend's house")
        ) {
            this.sendRestrictionMessage(POH_ENTER_RESTRICTION);
            return true;
        }
        return false;
    }

    private enforcePlayerVersusPlayerLootRestriction(action: MenuActionData): boolean {
        if (!this.data?.gameRules.restrictPlayerVersusPlayerLoot) return false;
        const widgetId = this.canonicalWidgetId(action.param1);
        if (widgetId === WILDY_LOOT_CHEST_ITEMS_UID) {
            const option = sanitizeMenuText(action.option);
            if (option.startsWith("Take") || option.startsWith("Bank")) {
                this.sendRestrictionMessage(PVP_LOOT_KEY_RESTRICTION);
                return true;
            }
        }
        if (
            widgetId === WILDY_LOOT_CHEST_WITHDRAWBANK_UID ||
            widgetId === WILDY_LOOT_CHEST_WITHDRAWINV_UID
        ) {
            this.sendRestrictionMessage(PVP_LOOT_KEY_RESTRICTION);
            return true;
        }
        return false;
    }

    private enforcePartyRoomRestriction(action: MenuActionData): boolean {
        if (!this.data?.gameRules.restrictFaladorPartyRoomBalloons) return false;
        const option = sanitizeMenuText(action.option).toLowerCase();
        if (option !== "burst") return false;
        const target = sanitizeMenuText(action.target).toLowerCase();
        if (target !== "party balloon") return false;
        this.sendRestrictionMessage(PARTY_BALLOON_RESTRICTION);
        return true;
    }

    private enforceItemLockRestriction(action: MenuActionData): boolean {
        if (this.getItemLockStatus() !== "COUNTED") return false;
        // Bank item widget children belong to BANKMAIN (12).
        if ((action.param1 >>> 16) !== BANKMAIN) return false;
        const bank = this.client.getItemContainer(BANK);
        if (!bank) return false;
        const slotItem = action.param0 >= 0 ? bank.getItem(action.param0) : null;
        const itemId = action.itemId > 1 ? action.itemId : slotItem?.getId() ?? -1;
        if (itemId <= 1) return false;
        const bankQuantity = this.bankQuantities.get(canonicalizeItemId(itemId, this.osrsClient)) ?? 0;
        const requested = withdrawRequested(action.option, bankQuantity);
        if (requested === NOT_A_WITHDRAW) return false;

        const canonical = canonicalizeItemId(itemId, this.osrsClient);
        if (requested === WITHDRAW_X) {
            const room = this.withdrawRoom(canonical);
            if (room <= 0) {
                this.sendWithdrawBlockedMessage(canonical, 0, room);
                return true;
            }
            if (room < bankQuantity) {
                this.pendingWithdrawLimit = room;
                this.pendingWithdrawLimitItem = canonical;
            }
            return false;
        }

        const freeSlots = this.freeInventorySlots();
        const definition = this.client.getItemDefinition(itemId);
        const takesOneSlotEach = definition ? !definition.isStackable() && this.client.getVarbitValue(BANK_WITHDRAWNOTES) !== 1 : true;
        const actual = takesOneSlotEach ? Math.min(requested, bankQuantity, freeSlots) : Math.min(requested, bankQuantity);
        const room = this.withdrawRoom(canonical);
        if (actual > room) {
            this.sendWithdrawBlockedMessage(canonical, actual, room);
            return true;
        }
        if (actual > 0) {
            this.pendingWithdraws.set(canonical, (this.pendingWithdraws.get(canonical) ?? 0) + actual);
            this.lastWithdrawTick = this.client.getTickCount();
        }
        return false;
    }

    private sendWithdrawXTypedBlockedMessage(itemId: number, typed: number, room: number): void {
        this.sendItemRestrictionMessage(
            itemId,
            `You can't withdraw ${compactStackSize(typed)} `,
            ` because you only have ${compactStackSize(room)} available. The rest is locked.`,
        );
    }

    private sendWithdrawBlockedMessage(itemId: number, requested: number, room: number): void {
        if (requested > room && room >= 0 && /^\d+$/.test(String(requested))) {
            // For a fixed Withdraw-N, mirror upstream's "only have X available" message when the
            // request exceeds both the bank stack and the usable amount.
            if (requested > room && requested > 1) {
                this.sendItemRestrictionMessage(
                    itemId,
                    `You can't withdraw ${formatStackSize(requested)} `,
                    ` because you only have ${formatStackSize(room)} available. The rest is locked.`,
                );
                return;
            }
        }
        if (room > 0) {
            this.sendItemRestrictionMessage(itemId, `You can withdraw ${formatStackSize(room)} more `, ". The rest is locked.");
        } else {
            this.sendItemRestrictionMessage(itemId, "", " is locked: you owned it before Bronzeman.");
        }
    }

    private freeInventorySlots(): number {
        const inventory = this.client.getItemContainer(INV);
        if (!inventory) return INVENTORY_SIZE;
        const count = inventory.getItems().filter((item) => item.getId() > 1 && item.getQuantity() > 0).length;
        return Math.max(0, INVENTORY_SIZE - count);
    }

    // ----- Bank / shop / GE overlays ------------------------------------------------------

    widgetOverlays(): WidgetOverlay[] {
        return [this.shopOverlay, this.bankOverlay];
    }

    private shopOverlaySignature(): string {
        return `${this.shopOpen ? 1 : 0}:${this.version}:${
            this.config.showUnlockedItemsIndicatorInShops() ? 1 : 0
        }:${this.data ? 1 : 0}`;
    }

    private bankOverlaySignature(): string {
        return `${this.getItemLockStatus()}:${this.version}:${
            this.config.showLockedItemPadlock() ? 1 : 0
        }:${this.config.showUsableAmount() ? 1 : 0}:${this.isStarted() ? 1 : 0}`;
    }

    private drawShopOverlay(context: WidgetOverlayDrawContext): { x: number; y: number; w: number; h: number }[] {
        if (!this.isStarted() || !this.data || !this.shopOpen) return [];
        if (!this.config.showUnlockedItemsIndicatorInShops()) return [];
        const items = this.widgetById(SHOPMAIN_ITEMS_UID);
        if (!items || items.isHidden()) return [];
        const bounds = items.getBounds();
        if (!bounds) return [];
        const children = items.getDynamicChildren();
        if (!children.length) return [];
        const checkmark = getCustomModIconCanvas(CHECKMARK_ICON_FRAME);
        if (!checkmark) return [];
        let texture: any;
        try {
            texture = context.renderer.createTextureFromCanvas("bu-shop-checkmark", checkmark);
        } catch {
            return [];
        }
        const covered: { x: number; y: number; w: number; h: number }[] = [];
        for (const child of children) {
            if (!child || child.isHidden()) continue;
            const itemId = child.getItemId();
            if (itemId <= 0) continue;
            let unlocked = false;
            try {
                unlocked = this.isItemUnlocked(itemId);
            } catch {
                continue;
            }
            if (!unlocked) continue;
            const b = child.getBounds();
            if (!b) continue;
            const x = b.x + b.width - CHECKMARK_SIZE - 1;
            const y = b.y + b.height - CHECKMARK_SIZE - 1;
            const clipX = Math.max(x, bounds.x);
            const clipY = Math.max(y, bounds.y);
            const clipRight = Math.min(x + CHECKMARK_SIZE, bounds.x + bounds.width);
            const clipBottom = Math.min(y + CHECKMARK_SIZE, bounds.y + bounds.height);
            if (clipRight <= clipX || clipBottom <= clipY) continue;
            const clipW = clipRight - clipX;
            const clipH = clipBottom - clipY;
            try {
                context.renderer.drawTexture(
                    texture,
                    clipX,
                    clipY,
                    clipW,
                    clipH,
                    clipW / CHECKMARK_SIZE,
                    clipH / CHECKMARK_SIZE,
                    0,
                    [0, 0, 0],
                    false,
                    false,
                    0.5,
                    (clipX - x) / CHECKMARK_SIZE,
                    (clipY - y) / CHECKMARK_SIZE,
                );
                covered.push({ x: clipX, y: clipY, w: clipW, h: clipH });
            } catch {}
        }
        return covered;
    }

    private drawBankItemOverlay(context: ItemSpriteDrawContext): void {
        if (!this.isStarted() || !this.data || this.getItemLockStatus() !== "COUNTED") return;
        const widget = context.widget;
        if (!widget || (widget.parentUid | 0) !== BANKMAIN_ITEMS_UID) return;
        const itemId = widget.itemId ?? -1;
        const quantity = widget.itemQuantity ?? 0;
        if (itemId <= 1 || quantity <= 0) return;
        if (this.startingQuantity(itemId) <= 0) return;
        const room = this.withdrawRoom(itemId);
        const padlock = getCustomModIconCanvas(PADLOCK_ICON_FRAME);
        const padlockWidth = padlock?.width ?? BRONZEMAN_PADLOCK_ICON.width;
        const padlockHeight = padlock?.height ?? BRONZEMAN_PADLOCK_ICON.height;
        const lockX = context.x + context.w - padlockWidth - 1;
        const lockY = context.y + 1;
        if (this.config.showLockedItemPadlock() && padlock) {
            try {
                const texture = context.renderer.createTextureFromCanvas("bu-bank-padlock", padlock);
                context.renderer.drawTexture(
                    texture,
                    lockX,
                    lockY,
                    padlockWidth,
                    padlockHeight,
                    1,
                    1,
                    0,
                    [0, 0, 0],
                    false,
                    false,
                    1,
                );
            } catch {}
        }
        if (room > 0 && this.config.showUsableAmount()) {
            const text = compactStackSize(room);
            let width = text.length * 6;
            try {
                width = context.fontLoader(FONT_PLAIN_11)?.measure(text) ?? width;
            } catch {}
            const centerX = lockX + padlockWidth / 2;
            const maxRight = context.x + context.w;
            const tx = Math.min(Math.trunc(centerX - width / 2), maxRight - width);
            const ty = lockY + padlockHeight;
            try {
                drawTextGL(
                    context.renderer, context.fontLoader, text,
                    tx + 1, ty + 1, Math.max(width + 4, 12), 14,
                    FONT_PLAIN_11, 0x000000, 0, 0, false, 1,
                );
                drawTextGL(
                    context.renderer, context.fontLoader, text,
                    tx, ty, Math.max(width + 4, 12), 14,
                    FONT_PLAIN_11, 0xcd8c52, 0, 0, false, 1,
                );
            } catch {}
        }
    }

    private applyBankFade(): void {
        this.applyBankFadeState(this.isStarted() && this.getItemLockStatus() === "COUNTED");
    }

    private resetBankFade(): void {
        this.applyBankFadeState(false);
    }

    private applyBankFadeState(active: boolean): void {
        if (!active && !this.hasFadedBankItems) return;
        const items = this.widgetById(BANKMAIN_ITEMS_UID);
        if (!items || items.isHidden()) {
            if (!active) this.hasFadedBankItems = false;
            return;
        }
        this.hasFadedBankItems = active;
        try {
            for (const item of items.getDynamicChildren()) {
                if (!item) continue;
                const itemId = item.getItemId();
                const quantity = item.getItemQuantity();
                const locked = active && itemId > 1 && quantity > 0 &&
                    this.startingQuantity(itemId) > 0 && this.withdrawRoom(itemId) <= 0;
                if (locked) {
                    if (item.getOpacity() !== LOCKED_OPACITY) item.setOpacity(LOCKED_OPACITY);
                } else if (item.getOpacity() === LOCKED_OPACITY) {
                    item.setOpacity(0);
                }
            }
        } catch {}
    }

    private dimLockedGrandExchangeSearchResults(): void {
        if (!this.isStarted() || !this.data || !this.geOffersOpen) return;
        if (!this.data.gameRules.preventGrandExchangeBuyOffers) return;
        const widget = this.widgetById(CHATBOX_MES_LAYER_SCROLLCONTENTS_UID);
        if (!widget) return;
        const children = widget.getDynamicChildren();
        if (!children || children.length < 2 || children.length % 3 !== 0) return;
        for (let i = 0; i < children.length; i += 3) {
            const itemWidget = children[i + 2];
            const itemId = itemWidget.getItemId();
            let unlocked = false;
            try {
                unlocked = this.isItemUnlocked(itemId);
            } catch {
                return;
            }
            if (!unlocked) {
                children[i].setHidden(true);
                children[i + 1].setOpacity(120);
                itemWidget.setOpacity(120);
            }
        }
    }

    // ----- Unlock toast overlay -----------------------------------------------------------

    private now(): number {
        return typeof performance !== "undefined" && typeof performance.now === "function" ? performance.now() : Date.now();
    }

    private enqueueToast(toast: { itemId: number; name: string; droppedBy?: string }): void {
        this.toastQueue.push(toast);
        if (!this.toast) this.startNextToast(this.now());
        this.notify();
    }

    private startNextToast(now: number): void {
        const next = this.toastQueue.shift();
        if (!next) {
            this.toast = undefined;
            return;
        }
        this.toast = {
            ...next,
            phase: "OPENING",
            phaseUntil: now + Math.max(10, this.config.unlockOverlayOpenAndCloseDuration()),
        };
    }

    private advanceToast(now: number): void {
        if (!this.toast) {
            if (this.toastQueue.length > 0) this.startNextToast(now);
            return;
        }
        if (now < this.toast.phaseUntil) return;
        if (this.toast.phase === "OPENING") {
            this.toast.phase = "SHOWING";
            this.toast.phaseUntil = now + Math.max(10, this.config.unlockOverlayItemVisibleDuration());
        } else if (this.toast.phase === "SHOWING") {
            if (this.toastQueue.length > 0) {
                this.startNextToast(now);
            } else {
                this.toast.phase = "CLOSING";
                this.toast.phaseUntil = now + Math.max(10, this.config.unlockOverlayOpenAndCloseDuration());
            }
        } else {
            this.toast = undefined;
            if (this.toastQueue.length > 0) this.startNextToast(now);
        }
    }

    private overlayProgress(now: number): number {
        if (!this.toast) return 0;
        const duration =
            this.toast.phase === "OPENING" || this.toast.phase === "CLOSING"
                ? Math.max(10, this.config.unlockOverlayOpenAndCloseDuration())
                : Math.max(10, this.config.unlockOverlayItemVisibleDuration());
        const elapsed = Math.max(0, now - (this.toast.phaseUntil - duration));
        return clamp01(elapsed / duration);
    }

    private overlaySignature(): string {
        if (!this.isStarted() || !this.data) return "";
        if (!this.config.showUnlockOverlay()) return "";
        const now = this.now();
        this.advanceToast(now);
        if (!this.toast) return "";
        const progress = this.overlayProgress(now);
        const step = this.toast.phase === "SHOWING" ? 100 : Math.round(progress * 100);
        return `${this.toast.itemId},${this.toast.phase},${step}`;
    }

    private drawOverlay(context: WidgetOverlayDrawContext): { x: number; y: number; w: number; h: number }[] {
        if (!this.isStarted() || !this.data || !this.config.showUnlockOverlay()) return [];
        const now = this.now();
        this.advanceToast(now);
        const toast = this.toast;
        if (!toast) return [];

        const openClose = Math.max(10, this.config.unlockOverlayOpenAndCloseDuration());
        let openProgress = 1;
        if (toast.phase === "OPENING") {
            openProgress = clamp01(1 - (toast.phaseUntil - now) / openClose);
        } else if (toast.phase === "CLOSING") {
            openProgress = clamp01((toast.phaseUntil - now) / openClose);
        }
        let verticalProgress: number;
        let horizontalProgress: number;
        if (openProgress < 0.5) {
            verticalProgress = openProgress / 0.5;
            horizontalProgress = 0;
        } else {
            verticalProgress = 1;
            horizontalProgress = (openProgress - 0.5) / 0.5;
        }

        const renderer = context.renderer;
        const canvasW = renderer.width || 765;
        const canvasH = renderer.height || 503;
        const scale = Math.max(1, Math.min(2.5, canvasH / 600));
        const fullW = OVERLAY_WIDTH * scale;
        const fullH = OVERLAY_HEIGHT * scale;
        const centerX = canvasW / 2;
        const originY = Math.round(canvasH * 0.08);
        const frameW = Math.max(1, Math.round(fullW * horizontalProgress));
        const frameH = Math.max(1, Math.round(fullH * verticalProgress));
        const x = Math.round(centerX - frameW / 2);
        const y = originY;

        // Leave room for the content area inside the frame.
        const contentAlpha = toast.phase === "SHOWING" ? 1 : clamp01(openProgress * 1.5 - 0.35);
        const border = this.config.unlockOverlayFrameBorderColor() ?? 0xffd59b6a;
        const [br, bg, bb, ba] = toRgbTuple(border);
        const borderWidth = Math.max(1, Math.round(2 * scale));

        renderer.drawRect(x, y, frameW, frameH, [0.06, 0.06, 0.06, 0.82 * ba]);
        renderer.drawRect(x, y, frameW, borderWidth, [br, bg, bb, ba]);
        renderer.drawRect(x, y + frameH - borderWidth, frameW, borderWidth, [br, bg, bb, ba]);
        renderer.drawRect(x, y, borderWidth, frameH, [br, bg, bb, ba]);
        renderer.drawRect(x + frameW - borderWidth, y, borderWidth, frameH, [br, bg, bb, ba]);

        if (frameW < fullW * 0.8 || frameH < fullH * 0.8) {
            return [{ x, y, w: frameW, h: frameH }];
        }

        const textColor = this.config.unlockOverlayItemTextColor() & 0xffffff;
        const white = 0xffffff;
        const lineH = 16 * scale;

        // Title.
        drawTextGL(
            renderer, context.fontLoader, "Item Unlocked",
            x, y + Math.round(4 * scale), frameW, lineH,
            FONT_BOLD_12, 0xd59b6a, 1, 0, true, contentAlpha, undefined, scale, scale,
        );

        // Item image on the left.
        const imgSize = 36 * scale;
        const imgX = x + Math.round(12 * scale);
        const imgY = y + Math.round(20 * scale);
        const image = context.itemImage?.(toast.itemId, 1, 1);
        if (image) {
            try {
                const texture = renderer.createTextureFromCanvas(`bu-unlock-${toast.itemId}`, image);
                renderer.drawTexture(texture, imgX, imgY, imgSize, imgSize * (32 / 36), 1, 1, 0, [0, 0, 0], false, false, contentAlpha);
            } catch {
                // The renderer may not be ready in headless/test draws; the text still shows.
            }
        }

        const textX = x + Math.round(56 * scale);
        const textW = Math.max(1, frameW - Math.round(68 * scale));
        drawTextGL(
            renderer, context.fontLoader, toast.name,
            textX, imgY, textW, lineH,
            FONT_BOLD_12, textColor, 0, 0, true, contentAlpha, undefined, scale, scale,
        );

        let detailY = imgY + Math.round(18 * scale);
        if (toast.droppedBy) {
            drawTextGL(
                renderer, context.fontLoader, `Drop from ${toast.droppedBy}`,
                textX, detailY, textW, lineH,
                FONT_PLAIN_11, 0xdcdcdc, 0, 0, true, contentAlpha, undefined, scale, scale,
            );
        }

        return [{ x, y, w: frameW, h: frameH }];
    }
}
