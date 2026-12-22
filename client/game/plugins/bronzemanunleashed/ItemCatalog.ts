/*
 * Ported from elertan's Bronzeman Unleashed (BSD-2-Clause).
 * Copyright (c) 2021, Elertan
 * See LICENSE in this directory.
 */
import type { Client } from "@runelite/api/Client";
import type { ObjTypeLoader } from "../../../rs/config/objtype/ObjTypeLoader";

/** RuneLite ItemMapping.ITEM_ENSOULED_*_HEAD: the re-animatable head maps to its tradeable head. */
const ENSOULED_HEAD_CANONICAL_IDS: Record<number, number> = {
    13447: 13448,
    13450: 13451,
    13453: 13454,
    13456: 13457,
    13459: 13460,
    13462: 13463,
    13465: 13466,
    13468: 13469,
    13471: 13472,
    13474: 13475,
    13477: 13478,
    13480: 13481,
    13483: 13484,
    13486: 13487,
    13489: 13490,
    13492: 13493,
    13495: 13496,
    13498: 13499,
    13501: 13502,
    13504: 13505,
    13507: 13508,
    13510: 13511,
    26996: 26997,
};

/** Upstream ItemUnlockService.MAP_ITEM_NAMES: variants that share one canonical item. */
const CANONICAL_ITEM_IDS_BY_NAME: Record<string, number> = {
    "Clue scroll (beginner)": 23182,
    "Clue scroll (easy)": 10180,
    "Clue scroll (medium)": 10254,
    "Clue scroll (hard)": 10234,
    "Clue scroll (elite)": 24773,
    "Clue scroll (master)": 19835,
    "Challenge scroll (medium)": 2842,
    "Challenge scroll (hard)": 7269,
    "Challenge scroll (elite)": 12128,
    "Key (medium)": 2832,
    "Key (elite)": 19812,
    "Loot key": 26651,
    "Black mask": 8921,
};
for (let charge = 1; charge <= 10; charge++) {
    CANONICAL_ITEM_IDS_BY_NAME[`Black mask (${charge})`] = 8921;
}

export type RawObjectType = {
    note?: number;
    noteTemplate?: number;
    placeholder?: number;
    placeholderTemplate?: number;
    isTradable?: boolean;
    name?: string;
};

export type ItemCatalogClient = Partial<Pick<Client, "getItemDefinition">> & {
    objTypeLoader?: Pick<ObjTypeLoader, "load">;
};

/** True when the raw cache definition marks the item as a bank placeholder. */
export function isPlaceholderItem(itemId: number, client: ItemCatalogClient): boolean {
    const type = rawType(client, itemId);
    return type?.placeholderTemplate !== undefined && type.placeholderTemplate >= 0;
}

function rawType(client: ItemCatalogClient, itemId: number): RawObjectType | undefined {
    try {
        return client.objTypeLoader?.load(itemId) as RawObjectType | undefined;
    } catch {
        return undefined;
    }
}

/**
 * Upstream ItemUnlockService.canonicalizeItemId: base item (not noted, not placeholder),
 * then name-based mappings for clue scrolls and charge variants.
 */
export function canonicalizeItemId(itemId: number, client: ItemCatalogClient): number {
    if (!(itemId > 1)) return itemId;
    let id = itemId | 0;
    const type = rawType(client, id);
    if (type) {
        if (type.placeholderTemplate !== undefined && type.placeholderTemplate >= 0 && type.placeholder && type.placeholder > 1) {
            id = type.placeholder;
        } else if (type.noteTemplate !== undefined && type.noteTemplate >= 0 && type.note && type.note > 1) {
            id = type.note;
        }
    }
    if (id !== itemId) {
        // Linked note / placeholder ids can point at another variant (for example a noted clue);
        // apply the name map to the base item.
        const baseType = rawType(client, id);
        if (baseType?.placeholderTemplate !== undefined && baseType.placeholderTemplate >= 0 && baseType.placeholder && baseType.placeholder > 1) {
            id = baseType.placeholder;
        } else if (baseType?.noteTemplate !== undefined && baseType.noteTemplate >= 0 && baseType.note && baseType.note > 1) {
            id = baseType.note;
        }
    }
    if (Object.prototype.hasOwnProperty.call(ENSOULED_HEAD_CANONICAL_IDS, id)) {
        return ENSOULED_HEAD_CANONICAL_IDS[id];
    }
    const name = client.getItemDefinition?.(id)?.getName() ?? rawType(client, id)?.name;
    if (name && Object.prototype.hasOwnProperty.call(CANONICAL_ITEM_IDS_BY_NAME, name)) {
        return CANONICAL_ITEM_IDS_BY_NAME[name];
    }
    return id;
}

/** Upstream ItemComposition.isTradeable, read from the raw cache definition. */
export function isTradeableItem(itemId: number, client: ItemCatalogClient): boolean {
    const type = rawType(client, itemId);
    if (type && typeof type.isTradable === "boolean") return type.isTradable;
    // Fallback for test doubles and partial caches: most item names with a GE value are tradeable;
    // without the raw type we do not exclude the item.
    return true;
}

export function itemName(itemId: number, client: ItemCatalogClient): string {
    return client.getItemDefinition?.(itemId)?.getName() || rawType(client, itemId)?.name || `Item ${itemId}`;
}
