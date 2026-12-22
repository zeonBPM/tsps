/*
 * Ported from elertan's Bronzeman Unleashed (BSD-2-Clause).
 * Copyright (c) 2021, Elertan
 * See LICENSE in this directory.
 */

export type StartMode = "NEW_ACCOUNT" | "EXISTING_ACCOUNT";

/** Upstream GameRules. Only local solo play is stored in TSPS. */
export interface GameRules {
    onlyForTradeableItems: boolean;
    allowManualUnlocks: boolean;
    restrictGroundItems: boolean;
    preventTradeOutsideGroup: boolean;
    preventTradeLockedItems: boolean;
    preventGrandExchangeBuyOffers: boolean;
    preventPlayerOwnedHouse: boolean;
    restrictPlayerVersusPlayerLoot: boolean;
    restrictFaladorPartyRoomBalloons: boolean;
    shareAchievementNotifications: boolean;
    valuableLootNotificationThreshold: number | null;
    partyPassword: string | null;
}

export function createDefaultGameRules(): GameRules {
    return {
        onlyForTradeableItems: true,
        allowManualUnlocks: false,
        restrictGroundItems: true,
        preventTradeOutsideGroup: true,
        preventTradeLockedItems: true,
        preventGrandExchangeBuyOffers: true,
        preventPlayerOwnedHouse: true,
        restrictPlayerVersusPlayerLoot: false,
        restrictFaladorPartyRoomBalloons: true,
        shareAchievementNotifications: true,
        valuableLootNotificationThreshold: 100000,
        partyPassword: null,
    };
}

export interface AccountConfiguration {
    storageMode: "LOCAL";
    startMode: StartMode;
}

export interface UnlockedItem {
    id: number;
    name: string;
    /** Account key of the player that unlocked it (player name in local mode). */
    acquiredBy: string;
    acquiredAt: string;
    droppedByNPCId?: number | null;
    manual: boolean;
    note?: string | null;
}

export interface StartingItems {
    countedAt: string;
    /** Canonical item id to locked quantity. */
    quantities: Record<string, number>;
}

export interface BronzemanAccountData {
    version: 1;
    configuration: AccountConfiguration;
    gameRules: GameRules;
    unlockedItems: Record<string, UnlockedItem>;
    startingItems?: StartingItems;
}

export type ItemLockStatus = "OFF" | "NOT_COUNTED" | "COUNTED";

export interface StartingCountChecklist {
    bankOpen: boolean;
    inventoryEmpty: boolean;
    equipmentEmpty: boolean;
    bankItems: number;
    coins: number;
    complete: boolean;
}

export const MAX_RULE_VALUE_LENGTH = 200;

/** Normalises a player name for local account keys (case-insensitive). */
export function accountKeyFor(name: string | null | undefined): string {
    return (name ?? "").trim().toLowerCase().replace(/\s+/g, " ");
}

/** RuneLite-style sanitised target text, without colour tags and non-breaking spaces. */
export function sanitizeMenuText(text: string): string {
    return text
        .replace(/<[^>]*>/g, "")
        .replace(/\u00a0/g, " ")
        .replace(/\s+/g, " ")
        .trim();
}
