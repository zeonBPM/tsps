/*
 * Resource Packs side panel (browser port of upstream HubPanel / side panel controls).
 * Packs are selected by URL or from the Resource Packs hub manifest.
 */
import { useEffect, useState, useSyncExternalStore } from "react";
import type { ResourcePacksPlugin } from "./ResourcePacksPlugin";

export type PackSlot = 0 | 1 | 2;

export interface HubPack {
    displayName: string;
    compatibleVersion?: string;
    author?: string;
    tags?: string[];
    internalName: string;
    commit: string;
    repo?: string;
    hasIcon?: boolean;
}

const groupStyle = {
    border: "1px solid #555",
    padding: 8,
    marginBottom: 10,
    borderRadius: 4,
} as const;

const fieldStyle = {
    width: "100%",
    boxSizing: "border-box",
    marginTop: 3,
    marginBottom: 4,
} as const;

const SLOT_LABELS: ReadonlyArray<[PackSlot, string]> = [
    [0, "Resource pack 1"],
    [1, "Resource pack 2"],
    [2, "Resource pack 3"],
];

export function ResourcePacksPanel({ plugin }: { plugin: ResourcePacksPlugin }): JSX.Element {
    useSyncExternalStore(plugin.subscribe, plugin.getVersion);
    const [paths, setPaths] = useState<Record<PackSlot, string>>(() => ({
        0: plugin.getPath(0),
        1: plugin.getPath(1),
        2: plugin.getPath(2),
    }));
    const [hubLoading, setHubLoading] = useState(false);
    const [hubError, setHubError] = useState<string | null>(null);
    const [query, setQuery] = useState("");

    const manifest = plugin.getHubManifest();

    const loadHub = async () => {
        setHubLoading(true);
        setHubError(null);
        try {
            await plugin.fetchHubManifest();
        } catch (error) {
            setHubError(error instanceof Error ? error.message : String(error));
        } finally {
            setHubLoading(false);
        }
    };

    useEffect(() => {
        if (plugin.getHubManifest().length === 0) void loadHub();
        // Only once when the panel opens.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const filter = query.trim().toLowerCase();
    const filtered = filter
        ? manifest.filter((pack) => {
              const haystack = [pack.displayName, pack.author ?? "", ...(pack.tags ?? [])]
                  .join(" ")
                  .toLowerCase();
              return haystack.includes(filter);
          })
        : manifest;

    return (
        <div>
            <div style={groupStyle}>
                <div>
                    <strong>Current pack</strong>
                </div>
                <div>{plugin.getStatus()}</div>
                {plugin.getPackDetail() && <div>{plugin.getPackDetail()}</div>}
                {plugin.getActiveBaseUrl() && (
                    <div style={{ wordBreak: "break-all", fontSize: 11 }}>
                        {plugin.getActiveBaseUrl()}
                    </div>
                )}
                <button type="button" onClick={() => void plugin.reloadPack()}>
                    Reload pack
                </button>
            </div>

            <div style={groupStyle}>
                <div>
                    <strong>Pack URLs</strong>
                </div>
                <p style={{ marginTop: 4 }}>
                    Use a raw.githubusercontent.com URL or a GitHub tree URL to a pack directory.
                </p>
                {SLOT_LABELS.map(([slot, label]) => (
                    <div key={slot}>
                        <label>
                            {label}
                            <input
                                style={fieldStyle}
                                value={paths[slot]}
                                placeholder="https://raw.githubusercontent.com/owner/repo/commit"
                                onChange={(event) =>
                                    setPaths((current) => ({
                                        ...current,
                                        [slot]: event.target.value,
                                    }))
                                }
                            />
                        </label>
                        <button
                            type="button"
                            onClick={() => plugin.setPath(slot, paths[slot])}
                        >
                            Use pack {slot + 1}
                        </button>
                    </div>
                ))}
            </div>

            <div style={groupStyle}>
                <div>
                    <strong>Resource Packs hub</strong>
                </div>
                <div style={{ marginTop: 4, marginBottom: 4 }}>
                    <button type="button" disabled={hubLoading} onClick={() => void loadHub()}>
                        {hubLoading ? "Loading..." : "Refresh pack list"}
                    </button>
                </div>
                {hubError && <div style={{ color: "#ff6b68" }}>{hubError}</div>}
                {manifest.length > 0 && (
                    <input
                        style={fieldStyle}
                        value={query}
                        placeholder="Search packs by name, author or tag"
                        onChange={(event) => setQuery(event.target.value)}
                    />
                )}
                <div style={{ maxHeight: 320, overflowY: "auto", marginTop: 4 }}>
                    {filtered.map((pack) => {
                        const icon = plugin.hubIconUrl(pack);
                        const selected = plugin.isHubPackSelected(pack.internalName);
                        return (
                            <button
                                key={pack.internalName}
                                type="button"
                                onClick={() => plugin.selectHubPack(pack.internalName)}
                                style={{
                                    display: "flex",
                                    gap: 8,
                                    alignItems: "center",
                                    width: "100%",
                                    textAlign: "left",
                                    padding: 4,
                                    marginBottom: 4,
                                    border: selected ? "1px solid #9d6a76" : "1px solid #444",
                                    borderRadius: 4,
                                    background: selected ? "#3a2b2f" : "transparent",
                                    color: "inherit",
                                    cursor: "pointer",
                                }}
                            >
                                {icon && (
                                    <img
                                        src={icon}
                                        alt=""
                                        width={36}
                                        height={36}
                                        style={{ objectFit: "contain", flex: "0 0 auto" }}
                                    />
                                )}
                                <span>
                                    <span>
                                        <strong>{pack.displayName}</strong>
                                        {selected ? " (selected)" : ""}
                                    </span>
                                    <br />
                                    <span style={{ fontSize: 11 }}>
                                        {pack.author ?? "Unknown author"}
                                        {pack.compatibleVersion ? ` · v${pack.compatibleVersion}` : ""}
                                    </span>
                                </span>
                            </button>
                        );
                    })}
                </div>
                {hubLoading && manifest.length === 0 && <div>Loading hub packs...</div>}
            </div>
        </div>
    );
}
