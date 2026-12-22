/*
 * Ported from elertan's Bronzeman Unleashed (BSD-2-Clause).
 * Copyright (c) 2021, Elertan
 * See LICENSE in this directory.
 */
import {
    readLocalStorageJson,
    removeLocalStorageItem,
    writeLocalStorageJson,
} from "../../../common/utils/localStorage";
import {
    accountKeyFor,
    createDefaultGameRules,
    type BronzemanAccountData,
    type GameRules,
    type StartingItems,
    type UnlockedItem,
} from "./model";

export const STORAGE_PREFIX = "bronzemanunleashed.v1";

export function storageKeyFor(accountName: string): string | undefined {
    const key = accountKeyFor(accountName);
    if (!key) return undefined;
    // Keep storage keys readable but safe for any player name characters.
    const safe = key.replace(/[^a-z0-9 _-]/g, "_").slice(0, 64);
    return `${STORAGE_PREFIX}.${safe}`;
}

function isFiniteInt(value: unknown): value is number {
    return typeof value === "number" && Number.isFinite(value) && Math.trunc(value) === value;
}

/** Reads stored rules with defaults for any missing or invalid field. */
export function normalizeGameRules(raw: unknown): GameRules {
    const rules = createDefaultGameRules();
    if (!raw || typeof raw !== "object") return rules;
    const source = raw as Record<string, unknown>;
    for (const key of Object.keys(rules) as (keyof GameRules)[]) {
        const value = source[key];
        if (value === undefined) continue;
        if (key === "valuableLootNotificationThreshold") {
            rules[key] = value === null ? null : isFiniteInt(value) && value >= 0 ? value : rules[key];
        } else if (key === "partyPassword") {
            rules[key] = value === null ? null : typeof value === "string" ? value : rules[key];
        } else if (typeof value === "boolean") {
            (rules as unknown as Record<string, boolean>)[key] = value;
        }
    }
    return rules;
}

function normalizeUnlockedItems(raw: unknown): Record<string, UnlockedItem> {
    const result: Record<string, UnlockedItem> = {};
    if (!raw || typeof raw !== "object") return result;
    for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
        if (!value || typeof value !== "object") continue;
        const item = value as Partial<UnlockedItem>;
        if (!isFiniteInt(item.id) || item.id <= 1) continue;
        const id = item.id;
        result[String(id)] = {
            id,
            name: typeof item.name === "string" && item.name ? item.name : `Item ${id}`,
            acquiredBy: typeof item.acquiredBy === "string" ? item.acquiredBy : "",
            acquiredAt: typeof item.acquiredAt === "string" ? item.acquiredAt : new Date(0).toISOString(),
            droppedByNPCId: isFiniteInt(item.droppedByNPCId) ? item.droppedByNPCId : null,
            manual: item.manual === true,
            note: typeof item.note === "string" && item.note ? item.note : null,
        };
    }
    return result;
}

function normalizeStartingItems(raw: unknown): StartingItems | undefined {
    if (!raw || typeof raw !== "object") return undefined;
    const source = raw as Partial<StartingItems>;
    if (!source.quantities || typeof source.quantities !== "object") return undefined;
    const quantities: Record<string, number> = {};
    for (const [key, value] of Object.entries(source.quantities as Record<string, unknown>)) {
        const id = Number(key);
        if (!isFiniteInt(id) || id <= 1 || !isFiniteInt(value) || value <= 0) continue;
        quantities[String(id)] = value;
    }
    return {
        countedAt: typeof source.countedAt === "string" ? source.countedAt : new Date(0).toISOString(),
        quantities,
    };
}

export function normalizeAccountData(raw: unknown, accountName: string): BronzemanAccountData | undefined {
    if (!raw || typeof raw !== "object") return undefined;
    const source = raw as Partial<BronzemanAccountData>;
    const configuration = source.configuration;
    if (!configuration || configuration.storageMode !== "LOCAL") return undefined;
    const startMode = configuration.startMode === "EXISTING_ACCOUNT" ? "EXISTING_ACCOUNT" : "NEW_ACCOUNT";
    return {
        version: 1,
        configuration: { storageMode: "LOCAL", startMode },
        gameRules: normalizeGameRules(source.gameRules),
        unlockedItems: normalizeUnlockedItems(source.unlockedItems),
        startingItems: startMode === "EXISTING_ACCOUNT" ? normalizeStartingItems(source.startingItems) : undefined,
    };
}

export function loadAccountData(accountName: string): BronzemanAccountData | undefined {
    const key = storageKeyFor(accountName);
    if (!key) return undefined;
    return normalizeAccountData(readLocalStorageJson<unknown>(key), accountName);
}

export function saveAccountData(accountName: string, data: BronzemanAccountData): boolean {
    const key = storageKeyFor(accountName);
    if (!key) return false;
    return writeLocalStorageJson(key, data);
}

export function deleteAccountData(accountName: string): void {
    const key = storageKeyFor(accountName);
    if (key) removeLocalStorageItem(key);
}

export function createAccountData(startMode: "NEW_ACCOUNT" | "EXISTING_ACCOUNT"): BronzemanAccountData {
    return {
        version: 1,
        configuration: { storageMode: "LOCAL", startMode },
        gameRules: createDefaultGameRules(),
        unlockedItems: {},
    };
}
