/*
 * Ported from elertan's Bronzeman Unleashed (BSD-2-Clause).
 * Copyright (c) 2021, Elertan
 * See LICENSE in this directory.
 */
import { useState, useSyncExternalStore } from "react";
import type { BronzemanUnleashedPlugin } from "./BronzemanUnleashedPlugin";
import type { GameRules } from "./model";

const labelStyle = { display: "block", marginBottom: 6 } as const;
const fieldStyle = { marginLeft: 6 } as const;
const groupStyle = {
    border: "1px solid #555",
    padding: 8,
    marginBottom: 10,
    borderRadius: 4,
} as const;

const RULES: ReadonlyArray<{ key: keyof GameRules; label: string }> = [
    { key: "onlyForTradeableItems", label: "Track only tradeable items" },
    { key: "allowManualUnlocks", label: "Allow manual unlocks" },
    { key: "restrictGroundItems", label: "Restrict ground items" },
    { key: "preventTradeOutsideGroup", label: "Prevent trades outside group (solo: all trades)" },
    { key: "preventTradeLockedItems", label: "Prevent trade accept (solo: all trades)" },
    { key: "preventGrandExchangeBuyOffers", label: "Prevent GE buy offers for locked items" },
    { key: "preventPlayerOwnedHouse", label: "Restrict POH access" },
    { key: "restrictPlayerVersusPlayerLoot", label: "Restrict PvP loot" },
    { key: "restrictFaladorPartyRoomBalloons", label: "Restrict Falador party balloons" },
];

export function BronzemanUnleashedPanel({ plugin }: { plugin: BronzemanUnleashedPlugin }): JSX.Element {
    useSyncExternalStore(plugin.subscribe, plugin.getVersion);
    const [error, setError] = useState<string | null>(null);
    const [unlockId, setUnlockId] = useState("");
    const [unlockNote, setUnlockNote] = useState("");

    const accountName = plugin.getAccountName();
    const configuration = plugin.getConfiguration();
    const status = plugin.getItemLockStatus();
    const rules = plugin.getGameRules();
    const unlocked = plugin.getUnlockedItems();

    if (!accountName) {
        return <div>Log in to set up Bronzeman Unleashed.</div>;
    }

    const run = (action: () => void) => {
        try {
            setError(null);
            action();
        } catch (caught) {
            setError(caught instanceof Error ? caught.message : String(caught));
        }
    };

    const renderSetup = () => (
        <div style={groupStyle}>
            <div><strong>Account setup</strong> ({accountName})</div>
            <p>Choose how this account starts. Local solo mode; group sync is not available.</p>
            <button type="button" onClick={() => run(() => plugin.setupAccount("NEW_ACCOUNT"))}>
                Start fresh account
            </button>{" "}
            <button type="button" onClick={() => run(() => plugin.setupAccount("EXISTING_ACCOUNT"))}>
                Use existing account
            </button>
        </div>
    );

    const renderExistingSetup = () => {
        const checklist = plugin.getChecklist();
        return (
            <div style={groupStyle}>
                <div><strong>Existing account items</strong></div>
                <p>Items you already own are locked in your bank. Open your bank with an empty inventory and equipment.</p>
                <div>{checklist.bankOpen ? "✓" : "✗"} Bank open</div>
                <div>{checklist.inventoryEmpty ? "✓" : "✗"} Inventory empty</div>
                <div>{checklist.equipmentEmpty ? "✓" : "✗"} Equipment empty</div>
                <div>Bank items: {checklist.bankItems}</div>
                <button
                    type="button"
                    disabled={!checklist.complete}
                    onClick={() => run(() => plugin.countStartingItems())}
                >
                    Count items and activate Bronzeman
                </button>
            </div>
        );
    };

    const renderActive = () => (
        <>
            <div style={groupStyle}>
                <div><strong>Bronzeman is active</strong> ({accountName})</div>
                <div>Unlocked items: {unlocked.length}</div>
                {status === "COUNTED" && <div>Existing bank items are counted and locked.</div>}
                <button type="button" onClick={() => run(() => plugin.resetAccount())}>
                    Reset Bronzeman data for this account
                </button>
            </div>

            <div style={groupStyle}>
                <div><strong>Game rules</strong></div>
                {RULES.map(({ key, label }) => (
                    <label key={key} style={labelStyle}>
                        <input
                            type="checkbox"
                            checked={rules[key] === true}
                            onChange={(event) => plugin.setRule(key, event.target.checked as never)}
                        />
                        {label}
                    </label>
                ))}
            </div>

            {rules.allowManualUnlocks && (
                <div style={groupStyle}>
                    <div><strong>Manual unlock</strong></div>
                    <label style={labelStyle}>
                        Item id
                        <input
                            style={fieldStyle}
                            value={unlockId}
                            onChange={(event) => setUnlockId(event.target.value)}
                            placeholder="e.g. 4151"
                        />
                    </label>
                    <label style={labelStyle}>
                        Note (optional)
                        <input
                            style={fieldStyle}
                            value={unlockNote}
                            onChange={(event) => setUnlockNote(event.target.value)}
                        />
                    </label>
                    <button
                        type="button"
                        onClick={() => run(() => {
                            plugin.manualUnlockItem(Number(unlockId), unlockNote);
                            setUnlockId("");
                            setUnlockNote("");
                        })}
                    >
                        Unlock item
                    </button>
                </div>
            )}

            <div style={groupStyle}>
                <div><strong>Unlocked items</strong></div>
                {unlocked.length === 0 && <div>No items unlocked yet.</div>}
                <div style={{ maxHeight: 220, overflowY: "auto" }}>
                    {unlocked.map((item) => (
                        <div key={item.id} style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                            <span>
                                {item.name} ({item.id}){item.manual ? " (manual)" : ""}
                            </span>
                            <button type="button" onClick={() => plugin.removeUnlockedItem(item.id)}>
                                Remove
                            </button>
                        </div>
                    ))}
                </div>
            </div>
        </>
    );

    return (
        <div>
            {error && <div style={{ color: "#ff6b68", marginBottom: 8 }}>{error}</div>}
            {!configuration
                ? renderSetup()
                : status === "NOT_COUNTED"
                  ? renderExistingSetup()
                  : renderActive()}
        </div>
    );
}
