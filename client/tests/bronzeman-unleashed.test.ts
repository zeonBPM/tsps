import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { GameState } from "@runelite/api/GameState";
import { ChatMessage, ItemContainerChanged, WidgetLoaded } from "@runelite/api/events";
import { WorldPoint } from "@runelite/api/coords/WorldPoint";
import { ConfigManager } from "@runelite/client/config/ConfigManager";
import { BronzemanUnleashedConfig } from "../game/plugins/bronzemanunleashed/BronzemanUnleashedConfig";
import { BronzemanUnleashedPlugin } from "../game/plugins/bronzemanunleashed/BronzemanUnleashedPlugin";
import { EXCLUDED_ITEM_IDS } from "../game/plugins/bronzemanunleashed/ExcludedItemIds";
import { canonicalizeItemId, isPlaceholderItem } from "../game/plugins/bronzemanunleashed/ItemCatalog";
import { accountKeyFor, sanitizeMenuText } from "../game/plugins/bronzemanunleashed/model";
import { storageKeyFor } from "../game/plugins/bronzemanunleashed/storage";

// Node has no window; the storage module reads window.localStorage when it is called.
const storage = new Map<string, string>();
(globalThis as any).window = {
    localStorage: {
        getItem: (key: string) => storage.get(key) ?? null,
        setItem: (key: string, value: string) => { storage.set(key, String(value)); },
        removeItem: (key: string) => { storage.delete(key); },
    },
};

// --- Config and registration -------------------------------------------------------------------

assert.equal(BronzemanUnleashedConfig.group, "bronzemanunleashed");
assert.equal(BronzemanUnleashedConfig.items.showAcquiredByInUnlockOverlay.keyName, "showAcquiredByInOverlay");
assert.equal(BronzemanUnleashedConfig.items.showAcquiredByInUnlockOverlayForSelf.keyName, "showAcquiredByInOverlayForSelf");
assert.equal(BronzemanUnleashedConfig.items.chatQuestNameColor.keyName, "chatQuestNameNameColor");
assert.equal(BronzemanUnleashedConfig.items.showUnlockOverlay.default, true);
assert.equal(BronzemanUnleashedConfig.items.unlockOverlayFrameBorderColor.default, 0xffd59b6a);
assert.equal(BronzemanUnleashedConfig.items.unlockOverlayItemTextColor.default, 0xffffffff);
assert.equal(BronzemanUnleashedConfig.items.unlockOverlayItemVisibleDuration.default, 1250);
assert.equal(BronzemanUnleashedConfig.items.unlockOverlayItemVisibleDuration.range?.max, 10000);
assert.equal(BronzemanUnleashedConfig.items.unlockOverlayOpenAndCloseDuration.default, 800);
assert.equal(BronzemanUnleashedConfig.items.chatColorOpaque.default, 0xffae6405);
assert.equal(BronzemanUnleashedConfig.items.chatRestrictionColor.default, 0xffff4a46);
assert.equal(BronzemanUnleashedConfig.items.showLockedItemPadlock.default, true);
assert.equal(BronzemanUnleashedConfig.items.useBronzemanIconOnMessages.default, false);
assert.equal(BronzemanUnleashedPlugin.descriptor.name, "Bronzeman Unleashed (BETA)");
assert.equal(BronzemanUnleashedPlugin.descriptor.configKey, "bronzemanunleashedplugin");
assert.equal(BronzemanUnleashedPlugin.descriptor.enabledByDefault, undefined, "on by default, as upstream");

const registry = readFileSync(join(__dirname, "../runelite/client/plugins/index.ts"), "utf8");
const list = registry.slice(registry.indexOf("CORE_PLUGINS"), registry.indexOf("];", registry.indexOf("CORE_PLUGINS")));
assert.match(list, /^\s+BronzemanUnleashedPlugin,$/m, "registered as a core plugin");

// --- Pure data helpers -------------------------------------------------------------------------
assert.equal(EXCLUDED_ITEM_IDS.has(20390), true);
assert.equal(EXCLUDED_ITEM_IDS.has(34623), true);
assert.equal(EXCLUDED_ITEM_IDS.size, 262);
assert.equal(accountKeyFor("  Test Player "), "test player");
assert.equal(storageKeyFor("Test Player"), "bronzemanunleashed.v1.test player");
assert.equal(sanitizeMenuText("Withdraw-<col=ff0000>5</col>"), "Withdraw-5");

// --- Fake client and OSRS client ---------------------------------------------------------------
const NAMES: Record<number, string> = {
    2: "Cannonball",
    995: "Coins",
    1337: "Untradeable thing",
    4151: "Abyssal whip",
    4152: "Abyssal whip",
    4153: "Abyssal whip",
    8921: "Black mask",
    9999: "Clue scroll (hard)",
    13190: "Old school bond",
};
const UNTRADEABLE = new Set([1337]);

function item(id: number, quantity: number): any {
    return { getId: () => id, getQuantity: () => quantity };
}

function fakeContainer(items: Array<[number, number]>): any {
    const slots = items.map(([id, quantity]) => item(id, quantity));
    return {
        getItems: () => slots,
        getItem: (slot: number) => slots[slot] ?? null,
    };
}

function fakeWidget(init: any = {}): any {
    const node: any = {
        uid: init.uid ?? 0,
        parentUid: init.parentUid ?? -1,
        text: init.text ?? "",
        itemId: init.itemId ?? -1,
        itemQuantity: init.itemQuantity ?? 0,
        opacity: init.opacity ?? 0,
        childIndex: init.childIndex ?? -1,
        hidden: !!init.hidden,
        isHiddenFlag: !!init.hidden,
        staticChildren: init.children ? [...init.children] : [],
        dynamicChildren: init.dynamic ? [...init.dynamic] : [],
    };
    node.getText = () => node.text;
    node.getItemId = () => node.itemId;
    node.getItemQuantity = () => node.itemQuantity;
    node.isHidden = () => node.isHiddenFlag || node.hidden;
    node.getStaticChildren = () => node.staticChildren;
    node.getDynamicChildren = () => node.dynamicChildren;
    node.getChild = (index: number) =>
        node.dynamicChildren.find((child: any) => child.getIndex() === index)
        ?? node.staticChildren[index]
        ?? null;
    node.getIndex = () => node.childIndex;
    node.getBounds = () => init.bounds ?? null;
    node.getOpacity = () => node.opacity;
    node.setOpacity = (value: number) => { node.opacity = value; return node; };
    node.setHidden = (value: boolean) => { node.hidden = value; node.isHiddenFlag = value; return node; };
    return node;
}

function makeEnv(accountName: string) {
    const messages: string[] = [];
    const stacks: any[] = [];
    const widgets = new Map<number, any>();
    const varbits = new Map<number, number>();
    const scriptsRun: number[] = [];
    const configManager = new ConfigManager(undefined);
    const containers = new Map<number, any>([
        [93, fakeContainer([])],
        [94, fakeContainer([])],
    ]);
    let tick = 0;
    const client: any = {
        getGameState: () => GameState.LOGGED_IN,
        getLocalPlayer: () => ({
            getName: () => accountName,
            getCombatLevel: () => 3,
            getAnimation: () => -1,
            getWorldLocation: () => new WorldPoint(3200, 3200, 0),
            getInteracting: () => null,
        }),
        getVarpValue: () => 0,
        getVarbitValue: (id: number) => varbits.get(id) ?? 0,
        getPlane: () => 0,
        getTickCount: () => tick++,
        getWidget: (uid: number) => widgets.get(uid | 0) ?? null,
        runScript: (id: number) => { scriptsRun.push(id); },
        getItemContainer: (id: number) => containers.get(id) ?? null,
        getItemDefinition: (id: number) => ({
            getId: () => id,
            getName: () => NAMES[id] ?? `Item ${id}`,
            getIntValue: () => -1,
            getStringValue: () => "",
            getLinkedNoteId: () => -1,
            getNote: () => -1,
            isStackable: () => id === 995 || id === 2,
            isMembers: () => false,
        }),
        getNpcDefinition: (id: number) => ({ getName: () => `NPC ${id}`, getActions: () => [] }),
    };
    const osrsClient: any = {
        localPlayerName: accountName,
        addGameMessage: (message: string) => messages.push(message),
        groundItems: { getAllStacks: () => stacks },
        objTypeLoader: {
            load: (id: number) => {
                if (id === 4152) return { note: 4151, noteTemplate: 0, placeholder: -1, placeholderTemplate: -1, isTradable: true, name: "Abyssal whip" };
                if (id === 4153) return { note: -1, noteTemplate: -1, placeholder: 4151, placeholderTemplate: 0, isTradable: true, name: "Abyssal whip" };
                return {
                    note: -1,
                    noteTemplate: -1,
                    placeholder: -1,
                    placeholderTemplate: -1,
                    isTradable: !UNTRADEABLE.has(id),
                    name: NAMES[id] ?? `Item ${id}`,
                };
            },
        },
    };
    const makePlugin = () => {
        const plugin = new BronzemanUnleashedPlugin(osrsClient, client, configManager);
        return plugin;
    };
    return { messages, stacks, containers, widgets, varbits, scriptsRun, configManager, client, osrsClient, makePlugin };
}

// --- Item canonicalisation ---------------------------------------------------------------------
{
    const env = makeEnv("Test Player");
    assert.equal(canonicalizeItemId(4152, env.osrsClient), 4151, "noted item maps to base item");
    assert.equal(canonicalizeItemId(4153, env.osrsClient), 4151, "placeholder maps to base item");
    assert.equal(canonicalizeItemId(9999, env.osrsClient), 10234, "clue scroll maps to canonical clue");
    assert.equal(canonicalizeItemId(8921, env.osrsClient), 8921);
    assert.equal(canonicalizeItemId(13447, env.osrsClient), 13448, "ensouled head maps to tradeable head");
    assert.equal(canonicalizeItemId(26996, env.osrsClient), 26997, "newer ensouled head maps to tradeable head");
    assert.equal(isPlaceholderItem(4153, env.osrsClient), true);
    assert.equal(isPlaceholderItem(4151, env.osrsClient), false);
}

// --- New account, unlocks, overlay, restrictions ------------------------------------------------
async function testNewAccount(): Promise<void> {
    const env = makeEnv("New Hero");
    const plugin = env.makePlugin();
    await plugin.start();
    assert.equal(plugin.isActive(), false);
    assert.deepEqual(plugin.getUnlockedItems(), []);

    assert.equal(plugin.setupAccount("NEW_ACCOUNT"), true);
    assert.equal(plugin.isActive(), true);
    assert.equal(plugin.getItemLockStatus(), "OFF");
    assert.equal(plugin.isItemUnlocked(995), true, "coins are auto unlocked");
    assert.equal(plugin.isItemUnlocked(13190), true, "bond is auto unlocked");

    env.messages.length = 0;
    assert.equal(plugin.tryUnlockItem(4151, 42), true);
    assert.equal(plugin.tryUnlockItem(4151), false, "already unlocked");
    assert.equal(plugin.tryUnlockItem(4152), false, "noted variant canonicalises to same item");
    assert.equal(plugin.tryUnlockItem(1337), false, "tradeable-only rule skips untradeable item");
    assert.equal(plugin.tryUnlockItem(20390), false, "excluded item id is skipped");
    assert.equal(plugin.tryUnlockItem(1), false, "id <= 1 is skipped");
    assert.equal(plugin.isItemUnlocked(4151), true);

    const plain = (message: string) => message.replace(/<col=[0-9a-f]+>/g, "");
    const unlockMessage = env.messages.find((message) => message.includes("Unlocked item"));
    assert.ok(unlockMessage, "unlock chat message sent");
    assert.match(plain(unlockMessage!), /Unlocked item Abyssal whip \(drop from NPC 42\)/);

    // Overlay has content after the unlock and draws rectangles.
    assert.notEqual(plugin.widgetOverlay.signature(), "");
    const drawn: unknown[] = [];
    const context: any = {
        renderer: {
            width: 1000,
            height: 600,
            drawRect: (...args: unknown[]) => drawn.push(args),
            createTextureFromCanvas: () => ({ tex: {}, w: 36, h: 32 }),
            drawTexture: () => {},
        },
        fontLoader: () => undefined,
        itemImage: () => undefined,
    };
    const rects = plugin.widgetOverlay.draw(context);
    assert.equal(rects.length, 1);
    assert.ok(drawn.length >= 4, "frame rectangles drawn");

    // Untradeable items unlock when the tradeable-only rule is off.
    plugin.setRule("onlyForTradeableItems", false);
    assert.equal(plugin.tryUnlockItem(1337), true);
    plugin.setRule("onlyForTradeableItems", true);

    // Manual unlock: disabled by default, then enabled.
    assert.throws(() => plugin.manualUnlockItem(2, "note"), /Manual unlocks are disabled/);
    plugin.setRule("allowManualUnlocks", true);
    env.messages.length = 0;
    plugin.manualUnlockItem(2, "test note");
    assert.equal(plugin.isItemUnlocked(2), true);
    const manualMessage = env.messages.find((message) => message.includes("Unlocked item"));
    assert.match(manualMessage!, /\(manual: test note\)/);
    assert.throws(() => plugin.manualUnlockItem(20390), /can not be unlocked/);

    env.messages.length = 0;
    plugin.removeUnlockedItem(2);
    assert.equal(plugin.isItemUnlocked(2), false);
    assert.ok(env.messages.some((message) => message.includes("has been removed from unlocked items.")));

    // Ground item restriction: only other-owned (2) stacks are blocked.
    env.stacks.push({ itemId: 4151, ownership: 2, tile: { x: 3200, y: 3200, level: 0 } });
    const groundAction = { param0: 3200, param1: 3200, opcode: 20, identifier: 4151, itemId: -1, option: "Take", target: "Abyssal whip", screenX: 0, screenY: 0 };
    env.messages.length = 0;
    assert.equal(plugin.onMenuOptionClicked(groundAction), true);
    assert.ok(env.messages.some((message) => message.includes("ground item restrictions")));
    plugin.setRule("restrictGroundItems", false);
    assert.equal(plugin.onMenuOptionClicked(groundAction), false);
    plugin.setRule("restrictGroundItems", true);
    env.stacks[0].ownership = 1;
    assert.equal(plugin.onMenuOptionClicked(groundAction), false, "self-owned stack allowed");
    env.stacks[0].ownership = 0;
    assert.equal(plugin.onMenuOptionClicked(groundAction), false, "unowned stack allowed");
    env.stacks[0].ownership = 2;
    env.stacks[0].tile = { x: 3200, y: 3200, level: 0 };
    assert.equal(plugin.onMenuOptionClicked({ ...groundAction, option: "Cast", opcode: 17 }), true);

    // Trade restriction in solo mode.
    const tradeAction = { param0: 0, param1: 0, opcode: 45, identifier: 0, itemId: -1, option: "Trade with", target: "Other", screenX: 0, screenY: 0 };
    env.messages.length = 0;
    assert.equal(plugin.onMenuOptionClicked(tradeAction), true);
    assert.ok(env.messages.some((message) => message.includes("You stand alone.")));
    plugin.setRule("preventTradeOutsideGroup", false);
    assert.equal(plugin.onMenuOptionClicked(tradeAction), false);
    plugin.setRule("preventTradeOutsideGroup", true);

    // POH and party room restrictions.
    assert.equal(plugin.onMenuOptionClicked({ ...tradeAction, option: "Friend's house", target: "" }), true);
    assert.equal(plugin.onMenuOptionClicked({ ...tradeAction, option: "Enter house", target: "New Hero's house" }), false);
    assert.equal(plugin.onMenuOptionClicked({ ...tradeAction, option: "Enter house", target: "Other's house" }), true);
    assert.equal(plugin.onMenuOptionClicked({ ...tradeAction, option: "Burst", target: "Party balloon" }), true);
    assert.equal(plugin.onMenuOptionClicked({ ...tradeAction, option: "Burst", target: "Balloon" }), false);

    // Reset removes local data for the account.
    assert.equal(plugin.resetAccount(), true);
    assert.equal(plugin.isActive(), false);
    await plugin.stop();
}

// --- Existing account counting and bank withdraw limits -----------------------------------------
async function testExistingAccount(): Promise<void> {
    const env = makeEnv("Existing Hero");
    const plugin = env.makePlugin();
    await plugin.start();
    plugin.setupAccount("EXISTING_ACCOUNT");
    assert.equal(plugin.getItemLockStatus(), "NOT_COUNTED");
    assert.equal(plugin.canUnlock(), false);
    assert.equal(plugin.tryUnlockItem(4151), false, "no unlocks before counting");

    // Bank open with 5 whips (3 of them owned before Bronzeman) and coins.
    const bank = fakeContainer([[4151, 5], [995, 10000]]);
    env.containers.set(95, bank);
    plugin.onItemContainerChanged(new ItemContainerChanged(95, bank));
    assert.equal(plugin.getChecklist().complete, true, "checklist complete with empty inventory/equipment");
    assert.equal(plugin.getChecklist().bankItems, 2);
    assert.equal(plugin.getChecklist().coins, 10000);

    env.messages.length = 0;
    plugin.countStartingItems();
    assert.equal(plugin.getItemLockStatus(), "COUNTED");
    assert.equal(plugin.startingQuantity(4151), 5);
    assert.ok(env.messages.some((message) => message.includes("Bronzeman is active!")));

    // Swap starting quantity to 3 to leave room for 2 withdrawals.
    (plugin as any).data.startingItems.quantities["4151"] = 3;
    assert.equal(plugin.withdrawRoom(4151), 2);

    const bankWidgetParam = (12 << 16) | 3;
    const tradeAction = { param0: 0, param1: 0, opcode: 45, identifier: 0, itemId: -1, option: "Trade with", target: "Other", screenX: 0, screenY: 0 };
    const withdraw = (option: string, itemId = 4151) => ({
        param0: 0, param1: bankWidgetParam, opcode: 57, identifier: 1, itemId, option, target: "Abyssal whip", screenX: 0, screenY: 0,
    });

    env.messages.length = 0;
    assert.equal(plugin.onMenuOptionClicked(withdraw("Withdraw-5")), true, "locked amount blocked");
    assert.ok(env.messages.some((message) => message.includes("only have 2 available")));

    // Withdraw-X opens the amount prompt with a limit, and an Enter over the limit is blocked.
    env.messages.length = 0;
    assert.equal(plugin.onMenuOptionClicked(withdraw("Withdraw-X")), false, "Withdraw-X allowed with limited prompt");
    const promptArgs: any[] = ["Enter amount:", 4151];
    plugin.onScriptPreFired(108, undefined, undefined, promptArgs);
    assert.equal(promptArgs[0], "Enter amount (max 2):");
    assert.equal(plugin.handleChatboxPromptKey({ mode: 7, keyTyped: 84, keyPressed: 13, text: "5" }), true);
    assert.ok(env.messages.some((message) => message.includes("You can't withdraw 5") && message.includes("only have 2 available")));
    assert.equal(env.scriptsRun.includes(138), true, "prompt closed after blocked Enter");
    assert.equal((plugin as any).pendingWithdrawLimit, -1);

    // Nested script VM title rewrite, and an allowed Enter passes through.
    assert.equal(plugin.onMenuOptionClicked(withdraw("Withdraw-X")), false);
    const promptVm: any = { stringStack: ["keep", "Enter amount:"], stringStackSize: 2 };
    plugin.onScriptPreFired(108, promptVm);
    assert.equal(promptVm.stringStack[1], "Enter amount (max 2):");
    assert.equal(plugin.handleChatboxPromptKey({ mode: 7, keyTyped: 84, keyPressed: 13, text: "2" }), false, "amount within limit passes");

    assert.equal(plugin.onMenuOptionClicked(withdraw("Withdraw-2")), false, "usable amount allowed");
    assert.equal(plugin.onMenuOptionClicked(withdraw("Withdraw-1")), true, "pending withdraw uses up room");
    assert.equal(plugin.withdrawRoom(4151), 0);

    // Bank fade: a fully locked stack is faded; a stack with room is restored.
    const bankItemsUid = (12 << 16) | 0x0c;
    const bankItemsWidget = fakeWidget({ uid: bankItemsUid });
    const lockedChild = fakeWidget({ parentUid: bankItemsUid, itemId: 4151, itemQuantity: 5, opacity: 0 });
    bankItemsWidget.dynamicChildren.push(lockedChild);
    env.widgets.set(bankItemsUid, bankItemsWidget);
    plugin.onScriptFinished(505);
    assert.equal(lockedChild.getOpacity(), 131, "fully locked bank stack fades");
    plugin.onItemContainerChanged(new ItemContainerChanged(95, fakeContainer([[4151, 5], [995, 10000]])));
    plugin.onScriptFinished(283);
    assert.equal(lockedChild.getOpacity(), 0, "stack with usable room is not faded");

    // GE search results: locked item row is hidden and dimmed; unlocked row stays.
    plugin.onWidgetLoaded(new WidgetLoaded(465));
    const scrollUid = (162 << 16) | 0x35;
    const rowLocked = [fakeWidget({ opacity: 0 }), fakeWidget({ opacity: 0 }), fakeWidget({ itemId: 4151, opacity: 0 })];
    const rowUnlocked = [fakeWidget({ opacity: 0 }), fakeWidget({ opacity: 0 }), fakeWidget({ itemId: 995, opacity: 0 })];
    env.widgets.set(scrollUid, fakeWidget({ uid: scrollUid, dynamic: [...rowLocked, ...rowUnlocked] }));
    plugin.onScriptFinished(751);
    assert.equal(rowLocked[0].isHidden(), true, "locked GE row title hidden");
    assert.equal(rowLocked[1].getOpacity(), 120);
    assert.equal(rowLocked[2].getOpacity(), 120);
    assert.equal(rowUnlocked[0].isHidden(), false, "unlocked GE row stays visible");
    assert.equal(rowUnlocked[2].getOpacity(), 0);

    // PvP loot key restriction.
    plugin.setRule("restrictPlayerVersusPlayerLoot", true);
    env.messages.length = 0;
    const lootChestItemsUid = (742 << 16) | 5;
    assert.equal(plugin.onMenuOptionClicked({ ...tradeAction, option: "Take", param1: lootChestItemsUid }), true);
    assert.ok(env.messages.some((message) => message.includes("loot keys")));
    assert.equal(plugin.onMenuOptionClicked({ ...tradeAction, option: "Withdraw", param1: (742 << 16) | 0x2c }), true);
    plugin.setRule("restrictPlayerVersusPlayerLoot", false);
    assert.equal(plugin.onMenuOptionClicked({ ...tradeAction, option: "Take", param1: lootChestItemsUid }), false);

    // POH board: each row checks its own name cell; friend's-house continue is blocked.
    const boardNameUid = (52 << 16) | 9;
    const namesWidget = fakeWidget({
        uid: boardNameUid,
        children: [
            fakeWidget({ childIndex: 0, text: "Other" }),
            fakeWidget({ childIndex: 1, text: "Existing Hero" }),
        ],
    });
    const otherButtonUid = (52 << 16) | 20;
    const selfButtonUid = (52 << 16) | 21;
    const friendButtonUid = (52 << 16) | 22;
    env.widgets.set(boardNameUid, namesWidget);
    env.widgets.set(otherButtonUid, fakeWidget({ uid: otherButtonUid, childIndex: 0, text: "Enter house" }));
    env.widgets.set(selfButtonUid, fakeWidget({ uid: selfButtonUid, childIndex: 1, text: "Enter house" }));
    env.widgets.set(friendButtonUid, fakeWidget({ uid: friendButtonUid, text: "Go to a friend's house" }));
    assert.equal(plugin.onMenuOptionClicked({ ...tradeAction, option: "Enter house", target: "", param1: otherButtonUid }), true);
    assert.equal(plugin.onMenuOptionClicked({ ...tradeAction, option: "Enter house", target: "", param1: selfButtonUid }), false);
    assert.equal(plugin.onMenuOptionClicked({ ...tradeAction, option: "Continue", opcode: 30, target: "", param1: friendButtonUid }), true);

    // Bank incinerator lowers the locked starting count after the bank drops.
    const confirmUid = (12 << 16) | 0x37;
    env.widgets.set(confirmUid, fakeWidget({ uid: confirmUid, dynamic: [fakeWidget({ itemId: 4151 })] }));
    assert.equal(plugin.onMenuOptionClicked({ ...tradeAction, option: "Destroy item", opcode: 57, param1: 0 }), false);
    assert.equal((plugin as any).destroyedItemId, 4151);
    plugin.onItemContainerChanged(new ItemContainerChanged(95, fakeContainer([[4151, 2], [995, 10000]])));
    assert.equal(plugin.startingQuantity(4151), 2, "destroyed locked items lower the starting count");

    // Non-bank widgets are not blocked.
    assert.equal(plugin.onMenuOptionClicked({ ...withdraw("Withdraw-5"), param1: (465 << 16) | 1 }), false);
    await plugin.stop();
}

// --- Collection log, minigames and overlays ----------------------------------------------------
async function testPortedFeatures(): Promise<void> {
    const env = makeEnv("Feature Hero");
    const plugin = env.makePlugin();
    await plugin.start();
    plugin.setupAccount("NEW_ACCOUNT");

    // Collection log chat message suppresses the duplicate unlock overlay.
    plugin.onChatMessage(new ChatMessage(0, "", "New item added to your collection log: Abyssal whip", null));
    env.messages.length = 0;
    assert.equal(plugin.tryUnlockItem(4151), true);
    assert.equal((plugin as any).toastQueue.length, 0, "collection log message suppresses duplicate overlay");

    // Collection log script unlocks an item; the POH host book varbit skips it.
    plugin.onScriptPreFired(4100, undefined, [2], []);
    assert.equal(plugin.isItemUnlocked(2), true, "collection log script unlocks item");
    plugin.setRule("onlyForTradeableItems", false);
    env.varbits.set(12061, 1);
    plugin.onScriptPreFired(4100, undefined, [1337], []);
    assert.equal(plugin.isItemUnlocked(1337), false, "POH host book script does not unlock");
    env.varbits.delete(12061);

    // Last Man Standing skips unlocks.
    env.varbits.set(5314, 1);
    assert.equal(plugin.tryUnlockItem(1337), false, "LMS skips unlocks");
    env.varbits.delete(5314);

    // Minigame/instance hides the unlock overlay and, when enabled, the unlock chat.
    (plugin as any).toastQueue.length = 0;
    (plugin as any).toast = undefined;
    env.configManager.setConfigValue(BronzemanUnleashedConfig, "hideUnlockChatInMinigames", true);
    env.varbits.set(5432, 1);
    env.messages.length = 0;
    assert.equal(plugin.tryUnlockItem(1337), true);
    assert.equal((plugin as any).toastQueue.length, 0, "minigame hides unlock overlay");
    assert.equal(env.messages.some((message) => message.includes("Unlocked item")), false, "minigame hides unlock chat");
    env.varbits.delete(5432);
    env.configManager.setConfigValue(BronzemanUnleashedConfig, "hideUnlockChatInMinigames", false);

    // Chatbox icon setting adds and removes the icon in the input widget.
    const chatInput = fakeWidget({ uid: (162 << 16) | 0x3a, text: "Hello" });
    (env.osrsClient as any).widgetManager = { getWidgetByUid: (uid: number) => env.widgets.get(uid | 0) ?? null };
    env.widgets.set((162 << 16) | 0x3a, chatInput);
    env.configManager.setConfigValue(BronzemanUnleashedConfig, "useBronzemanIconOnNames", true);
    plugin.onGameTick();
    assert.equal(chatInput.getText(), "<img=1000>Hello");
    env.configManager.setConfigValue(BronzemanUnleashedConfig, "useBronzemanIconOnNames", false);
    plugin.onGameTick();
    assert.equal(chatInput.getText(), "Hello");

    // Plugin messages get the icon tag when enabled.
    env.messages.length = 0;
    env.configManager.setConfigValue(BronzemanUnleashedConfig, "useBronzemanIconOnMessages", true);
    plugin.setRule("onlyForTradeableItems", true);
    plugin.onMenuOptionClicked({ param0: 0, param1: 0, opcode: 45, identifier: 0, itemId: -1, option: "Trade with", target: "Other", screenX: 0, screenY: 0 });
    assert.ok(env.messages.some((message) => message.includes("<img=1000>")));
    env.configManager.setConfigValue(BronzemanUnleashedConfig, "useBronzemanIconOnMessages", false);

    await plugin.stop();
}

// --- Persistence across sessions ----------------------------------------------------------------
async function testPersistence(): Promise<void> {
    const env = makeEnv("Persist Hero");
    const first = env.makePlugin();
    await first.start();
    first.setupAccount("NEW_ACCOUNT");
    assert.equal(first.tryUnlockItem(4151), true);
    await first.stop();

    const second = env.makePlugin();
    env.messages.length = 0;
    await second.start();
    assert.equal(second.isActive(), true);
    assert.equal(second.isItemUnlocked(4151), true);
    assert.ok(env.messages.some((message) => message.includes("Loaded with 1 unlocked items.")));
    await second.stop();
}

async function main(): Promise<void> {
    await testNewAccount();
    await testExistingAccount();
    await testPortedFeatures();
    await testPersistence();
    console.log("bronzeman-unleashed: all checks passed");
}

main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
});
