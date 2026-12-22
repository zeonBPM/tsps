/*
 * Ported from elertan's Bronzeman Unleashed (BSD-2-Clause).
 * Copyright (c) 2021, Elertan
 * See LICENSE in this directory.
 */
import { ConfigGroup, ConfigItem, ConfigSection } from "@runelite/client/config/ConfigItem";

const SECTION_OVERLAY = ConfigSection({ name: "Unlock Overlay", position: 1 });
const SECTION_SHOP = ConfigSection({ name: "Shop", position: 2 });
const SECTION_CHAT = ConfigSection({ name: "Chat", position: 3 });
const SECTION_PARTY = ConfigSection({ name: "Party", position: 4 });
const SECTION_MINIGAME = ConfigSection({ name: "Minigames", position: 5 });
const SECTION_EXISTING = ConfigSection({ name: "Existing accounts", position: 6 });
const SECTION_DEBUG = ConfigSection({ name: "Debug", position: 99 });

/** Upstream BUPluginConfig: group, storage keys, defaults, ranges and sections. */
export const BronzemanUnleashedConfig = ConfigGroup(
    "bronzemanunleashed",
    {
        showUnlockOverlay: ConfigItem({
            name: "Enabled",
            description: "Shows an overlay when a new item is acquired",
            section: SECTION_OVERLAY.name,
            default: true,
        }),
        showAcquiredByInUnlockOverlay: ConfigItem({
            keyName: "showAcquiredByInOverlay",
            name: "Show acquired by",
            description: "When the Unlocked Item overlay pops up, should that include who acquired that item when playing group bronzeman mode?",
            section: SECTION_OVERLAY.name,
            default: true,
        }),
        showAcquiredByInUnlockOverlayForSelf: ConfigItem({
            keyName: "showAcquiredByInOverlayForSelf",
            name: "Show acquired by for self",
            description: "When the Unlocked Item overlay pops up, should that include who acquired that item when playing group bronzeman mode when its you?",
            section: SECTION_OVERLAY.name,
            default: false,
        }),
        unlockOverlayFrameBorderColor: ConfigItem<number>({
            name: "Frame border color",
            description: "The color used to draw the frame border",
            section: SECTION_OVERLAY.name,
            color: true,
            alpha: true,
            default: 0xffd59b6a,
        }),
        unlockOverlayItemTextColor: ConfigItem({
            name: "Item text color",
            description: "The color used to draw the item text",
            section: SECTION_OVERLAY.name,
            color: true,
            default: 0xffffffff,
        }),
        unlockOverlayItemVisibleDuration: ConfigItem({
            name: "Item visible (ms)",
            description: "The duration in milliseconds that the item will be visible on the overlay",
            section: SECTION_OVERLAY.name,
            range: { min: 10, max: 10000 },
            default: 1250,
        }),
        unlockOverlayOpenAndCloseDuration: ConfigItem({
            name: "Open and close (ms)",
            description: "The duration in milliseconds that the overlay will be open and close",
            section: SECTION_OVERLAY.name,
            range: { min: 10, max: 10000 },
            default: 800,
        }),
        showUnlockedItemsIndicatorInShops: ConfigItem({
            name: "Show indicator in shops",
            description: "Whether to show an indicator in the shop item list indicating whether the item is unlocked or not",
            section: SECTION_SHOP.name,
            default: true,
        }),
        showItemUnlocksInChat: ConfigItem({
            name: "Show item unlocks",
            description: "Whether to show the unlock of an item in the chat",
            section: SECTION_CHAT.name,
            default: true,
        }),
        useChatColor: ConfigItem({
            name: "Use chat color",
            description: "Whether to use the below set chat color, otherwise will default to standard colors (only applies to main color)",
            section: SECTION_CHAT.name,
            default: true,
        }),
        chatColorOpaque: ConfigItem({
            name: "Chat color opaque",
            description: "The color of the plugin's chat when chatbox is opaque",
            section: SECTION_CHAT.name,
            color: true,
            default: 0xffae6405,
        }),
        chatColorTransparent: ConfigItem({
            name: "Chat color transparent",
            description: "The color of the plugin's chat when chatbox is transparent",
            section: SECTION_CHAT.name,
            color: true,
            default: 0xffd59b6a,
        }),
        chatPlayerNameColor: ConfigItem({
            name: "Player name color",
            description: "The color used for a player name in the chat",
            section: SECTION_CHAT.name,
            color: true,
            default: 0xff7c85f7,
        }),
        chatItemNameColor: ConfigItem({
            name: "Item name color",
            description: "The color used for a item name in the chat",
            section: SECTION_CHAT.name,
            color: true,
            default: 0xffbb2828,
        }),
        chatHighlightColor: ConfigItem({
            name: "Highlight color",
            description: "The color used to highlight certain things in the chat",
            section: SECTION_CHAT.name,
            color: true,
            default: 0xffbb2828,
        }),
        chatNPCNameColor: ConfigItem({
            name: "NPC name color",
            description: "The color used for a NPC in the chat",
            section: SECTION_CHAT.name,
            color: true,
            default: 0xff34a541,
        }),
        chatCombatTaskColor: ConfigItem({
            name: "Combat task color",
            description: "The color used for a combat task in the chat",
            section: SECTION_CHAT.name,
            color: true,
            default: 0xff199d28,
        }),
        chatQuestNameColor: ConfigItem({
            keyName: "chatQuestNameNameColor",
            name: "Quest name color",
            description: "The color used for a quest name in the chat",
            section: SECTION_CHAT.name,
            color: true,
            default: 0xff0dacf2,
        }),
        chatRestrictionColor: ConfigItem({
            name: "Restriction color",
            description: "The color used to notify you of a restriction that is in palce in the chat",
            section: SECTION_CHAT.name,
            color: true,
            default: 0xffff4a46,
        }),
        chatErrorColor: ConfigItem({
            name: "Error color",
            description: "The color used for an error in the chat",
            section: SECTION_CHAT.name,
            color: true,
            default: 0xffff4a46,
        }),
        useItemIconsInChat: ConfigItem({
            name: "Use item icons",
            description: "Whether to prepend item icons before the item name in the chat",
            section: SECTION_CHAT.name,
            default: true,
        }),
        useBronzemanIconOnNames: ConfigItem({
            name: "Icon next to names",
            description: "Whether to show the Bronzeman helmet icon next to your name and the names of group members in the chat",
            section: SECTION_CHAT.name,
            default: true,
        }),
        useBronzemanIconOnMessages: ConfigItem({
            name: "Icon on plugin messages",
            description: "Whether to show the Bronzeman helmet icon in front of the messages of this plugin in the chat",
            section: SECTION_CHAT.name,
            default: false,
        }),
        hideUnlockOverlayInMinigames: ConfigItem({
            name: "Hide unlock overlay",
            description: "Hides the item unlock overlay in minigames/instances (Inferno, Gauntlet, raids, etc.)",
            section: SECTION_MINIGAME.name,
            default: true,
        }),
        hideUnlockChatInMinigames: ConfigItem({
            name: "Hide unlock chat",
            description: "Hides the item unlock chat message in minigames/instances",
            section: SECTION_MINIGAME.name,
            default: false,
        }),
        showLockedItemPadlock: ConfigItem({
            name: "Show padlock",
            description: "Shows a padlock on bank items that hold locked items",
            section: SECTION_EXISTING.name,
            position: 1,
            default: true,
        }),
        showUsableAmount: ConfigItem({
            name: "Show usable amount",
            description: "Shows how many of a bank item you can withdraw, below the padlock",
            section: SECTION_EXISTING.name,
            position: 2,
            default: true,
        }),
        shouldChangeToPartyEvenIfAlreadyInParty: ConfigItem({
            name: "Auto-join even if already in party",
            description: "Whether to change to the party even if you are already in a party",
            section: SECTION_PARTY.name,
            hidden: true,
            default: false,
        }),
        accountConfigMapJson: ConfigItem<string | null>({
            name: "Account config map json",
            description: "A map of account names to their respective config",
            hidden: true,
            default: null,
        }),
        autoOpenAccountConfigurationDisabledForAccountHashesJson: ConfigItem<string | null>({
            name: "No account configuration for account hashes json",
            description: "A list of account hashes to not automatically open up the account configuration for",
            hidden: true,
            default: null,
        }),
        enableDebugCommands: ConfigItem({
            name: "Enable debug commands",
            description: "Allows !bu: chat commands for testing (e.g. !bu:pet_following)",
            section: SECTION_DEBUG.name,
            default: false,
        }),
    },
    {
        sections: {
            overlaySection: SECTION_OVERLAY,
            shopSection: SECTION_SHOP,
            chatSection: SECTION_CHAT,
            partySection: SECTION_PARTY,
            minigameSection: SECTION_MINIGAME,
            existingAccountSection: SECTION_EXISTING,
            debugSection: SECTION_DEBUG,
        },
    },
);
