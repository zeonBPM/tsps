/*
 * Ported from Resource Packs 2.1.3 (BSD-2-Clause).
 * Copyright (c) 2020, Melky
 * Copyright (c) 2025, Ron Young <https://github.com/raiyni>
 * Copyright (c) 2026, Alex Bristow <https://github.com/abristow3>
 * See LICENSE in this directory.
 *
 * Browser port: packs are loaded from a URL (raw GitHub or GitHub tree URL) or the Resource
 * Packs hub manifest, because the client has no local filesystem access.
 */
import { createElement } from "react";
import type { Client } from "@runelite/api/Client";
import type { ConfigChanged, GameStateChanged } from "@runelite/api/events";
import { GameState } from "@runelite/api/GameState";
import { ConfigManager } from "@runelite/client/config/ConfigManager";
import type { ConfigOf } from "@runelite/client/config/ConfigItem";
import { Plugin, type PluginDescriptor } from "@runelite/client/plugins/Plugin";
import { CLIENT_TOKEN, inject } from "@runelite/client/plugins/PluginInjector";
import { ClientImpl } from "@runelite/impl/ClientImpl";
import { addSpriteOverride, removeSpriteOverride } from "../../../widgets/gl/spriteOverrides";
import type { OsrsClient } from "../../OsrsClient";
import { fetchPack, normalizePackUrl, type LoadedPack } from "./PackReader";
import { ResourcePacksConfig, ResourcePack } from "./ResourcePacksConfig";
import { SPRITE_OVERRIDES } from "./SpriteOverrides";
import {
    buildWidgetOverrides,
    applyWidgetOverride,
    resetWidgetOverrides,
    type WidgetOverrideMap,
} from "./WidgetOverrides";
import {
    ResourcePacksPanel,
    type HubPack,
    type PackSlot,
} from "./ResourcePacksPanel";

export const HUB_MANIFEST_URL =
    "https://raw.githubusercontent.com/melkypie/resource-packs/github-actions/manifest.js";
export const HUB_RAW_BASE = "https://raw.githubusercontent.com/melkypie/resource-packs";

const PATH_PROPS: Record<PackSlot, "resourcePackPath" | "resourcePack2Path" | "resourcePack3Path"> = {
    0: "resourcePackPath",
    1: "resourcePack2Path",
    2: "resourcePack3Path",
};
const PACK_ENUM: Record<PackSlot, ResourcePack> = {
    0: ResourcePack.FIRST,
    1: ResourcePack.SECOND,
    2: ResourcePack.THIRD,
};

const REFRESH_KEYS = new Set([
    "resourcePack",
    "resourcePackPath",
    "resourcePack2Path",
    "resourcePack3Path",
    "selectedHubPack",
    "allowLoginScreen",
    "allowOverlayColor",
    "allowSpellsPrayers",
    "allowCrossSprites",
    "allowChatColor",
    "allowColorPack",
    "colorPack",
    "colorPackOverlay",
]);

// Upstream SpritesOverride skips these.
const SKIPPED_SPRITE_IDS = new Set([169]); // COMPASS

interface RawGithubLocation {
    owner: string;
    repo: string;
    ref: string;
    prefix: string;
}

function parseRawGithub(baseUrl: string): RawGithubLocation | undefined {
    try {
        const parsed = new URL(baseUrl);
        if (parsed.hostname !== "raw.githubusercontent.com") return undefined;
        const parts = parsed.pathname.split("/").filter(Boolean).map(decodeURIComponent);
        if (parts.length < 3) return undefined;
        return {
            owner: parts[0],
            repo: parts[1],
            ref: parts[2],
            prefix: parts.slice(3).join("/"),
        };
    } catch {
        return undefined;
    }
}

const IDS_BY_PATH = new Map<string, number[]>();
for (const [id, folder, name] of SPRITE_OVERRIDES) {
    const key = `${folder}/${name}`;
    const list = IDS_BY_PATH.get(key);
    if (list) list.push(id);
    else IDS_BY_PATH.set(key, [id]);
}

// GLOW_SPRITES in upstream SpritesOverride: skill glow sprite id -> base skill sprite id.
const GLOW_BY_BASE = new Map<number, number>();
for (const [id, folder, name] of SPRITE_OVERRIDES) {
    if (folder !== "skill" || !name.endsWith("_glow")) continue;
    const baseIds = IDS_BY_PATH.get(`skill/${name.slice(0, -5)}`);
    if (baseIds && baseIds.length > 0) GLOW_BY_BASE.set(baseIds[0], id);
}

function applyScreenGlowToData(data: Uint8ClampedArray): void {
    for (let i = 0; i < data.length; i += 4) {
        const alpha = data[i + 3];
        if (alpha === 0) continue;
        const r = data[i];
        const g = data[i + 1];
        const b = data[i + 2];
        const min = Math.min(r, Math.min(g, b));
        let nr = (208 + r * 0.055 - g * 0.08 - b * 0.094 + min * 0.11) | 0;
        let ng = (208 - r * 0.041 + g * 0.064 - b * 0.096 + min * 0.07) | 0;
        let nb = (142 - r * 0.024 + g * 0.106 + b * 0.269 - min * 0.17) | 0;
        nr = Math.min(255, Math.max(0, nr));
        ng = Math.min(255, Math.max(0, ng));
        nb = Math.min(255, Math.max(0, nb));
        data[i] = nr;
        data[i + 1] = ng;
        data[i + 2] = nb;
    }
}

async function deriveGlowSprite(url: string): Promise<string | undefined> {
    if (typeof document === "undefined" || typeof createImageBitmap !== "function") return undefined;
    const response = await fetch(url);
    if (!response.ok) return undefined;
    const bitmap = await createImageBitmap(await response.blob());
    const canvas = document.createElement("canvas");
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
        bitmap.close?.();
        return undefined;
    }
    ctx.drawImage(bitmap, 0, 0);
    bitmap.close?.();
    const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
    applyScreenGlowToData(image.data);
    ctx.putImageData(image, 0, 0);
    return canvas.toDataURL("image/png");
}

/**
 * Resource Packs: applies a resource pack's sprites and widget colour/opacity/type overrides.
 *
 * Pack files are fetched from a URL. Hub packs use their manifest commit on raw.githubusercontent.com.
 * Local directory paths, chat colours, overlay colour, login screen, cross sprites, the creator
 * tools and the experimental colour-pack feature are not available in this client (see README).
 */
export class ResourcePacksPlugin extends Plugin {
    static descriptor: PluginDescriptor = {
        name: "Resource Packs",
        description:
            "Allows use of resource packs to change sprites, widget colours and other interface elements",
        tags: ["resource", "packs", "interface", "sprites", "theme", "cosmetic"],
        configKey: "resourcepacksplugin",
    };

    static config = ResourcePacksConfig;

    private readonly osrsClient: OsrsClient;
    private readonly client: Client;
    private readonly configManager: ConfigManager;
    readonly config: ConfigOf<typeof ResourcePacksConfig>;

    private version = 0;
    private readonly listeners = new Set<() => void>();
    private loadToken = 0;
    private reloadTimer?: ReturnType<typeof setTimeout>;
    private status = "No resource pack selected";
    private activeBaseUrl = "";
    private loadedPack?: LoadedPack;
    private widgetOverrides: WidgetOverrideMap = new Map();
    private readonly savedWidgets = new Map<any, any>();
    private readonly appliedSpriteIds = new Set<number>();
    private spriteCount = 0;

    constructor(osrsClient?: OsrsClient, client?: Client, configManager?: ConfigManager) {
        super();
        this.osrsClient = osrsClient ?? inject<OsrsClient>(CLIENT_TOKEN);
        this.client = client ?? new ClientImpl(this.osrsClient);
        this.configManager = configManager ?? inject(ConfigManager);
        this.config = this.configManager.getConfig(ResourcePacksConfig);
    }

    protected override async startUp(): Promise<void> {
        this.scheduleReload();
    }

    protected override async shutDown(): Promise<void> {
        if (this.reloadTimer) clearTimeout(this.reloadTimer);
        this.reloadTimer = undefined;
        this.loadToken++;
        this.resetWidgets();
        this.resetSprites();
        this.widgetOverrides = new Map();
        this.loadedPack = undefined;
        this.notify();
    }

    onConfigChanged(event: ConfigChanged): void {
        if (event.getGroup() !== ResourcePacksConfig.group) return;
        if (REFRESH_KEYS.has(event.getKey())) this.scheduleReload();
        this.notify();
    }

    onGameStateChanged(event: GameStateChanged): void {
        if (event.getGameState() === GameState.LOGGED_IN && this.widgetOverrides.size > 0) {
            this.applyAllWidgetOverrides();
        }
    }

    onScriptFinished(scriptId: number): void {
        const list = this.widgetOverrides.get(scriptId);
        if (!list) return;
        for (const override of list) {
            applyWidgetOverride(
                this.osrsClient.widgetManager,
                this.client,
                override,
                this.savedWidgets,
            );
        }
    }

    // ----- Panel API ---------------------------------------------------------------------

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
                console.error("[ResourcePacks] panel listener failed", error);
            }
        }
    }

    getStatus(): string {
        return this.status;
    }

    getActiveBaseUrl(): string {
        return this.activeBaseUrl;
    }

    getPackDetail(): string {
        if (!this.loadedPack) return "";
        const overrideScripts = this.widgetOverrides.size;
        let overrideCount = 0;
        for (const list of this.widgetOverrides.values()) overrideCount += list.length;
        return `${this.spriteCount} sprites, ${overrideCount} widget overrides on ${overrideScripts} scripts${
            this.loadedPack.legacyProperties ? " (legacy color.properties)" : ""
        }`;
    }

    getPath(slot: PackSlot): string {
        return this.config[PATH_PROPS[slot]]() || "";
    }

    setPath(slot: PackSlot, url: string): void {
        this.configManager.setConfigValue(ResourcePacksConfig, "resourcePack", PACK_ENUM[slot]);
        this.configManager.setConfigValue(ResourcePacksConfig, PATH_PROPS[slot], url.trim());
        this.scheduleReload();
    }

    getHubManifest(): HubPack[] {
        const stored = this.config.hubPacks();
        if (!stored) return [];
        try {
            const parsed = JSON.parse(stored);
            return Array.isArray(parsed) ? (parsed as HubPack[]) : [];
        } catch {
            return [];
        }
    }

    async fetchHubManifest(): Promise<HubPack[]> {
        const response = await fetch(HUB_MANIFEST_URL);
        if (!response.ok) throw new Error(`Hub manifest request failed (${response.status})`);
        const packs = (await response.json()) as HubPack[];
        if (!Array.isArray(packs)) throw new Error("Hub manifest is not a list");
        this.configManager.setConfiguration("resourcepacks", "hubPacks", JSON.stringify(packs));
        this.notify();
        return packs;
    }

    selectHubPack(internalName: string): void {
        this.configManager.setConfiguration("resourcepacks", "selectedHubPack", internalName);
        this.configManager.setConfigValue(ResourcePacksConfig, "resourcePack", ResourcePack.HUB);
        this.scheduleReload();
    }

    hubIconUrl(pack: HubPack): string | undefined {
        return pack.hasIcon === false ? undefined : `${HUB_RAW_BASE}/${pack.commit}/icon.png`;
    }

    isHubPackSelected(internalName: string): boolean {
        return (
            this.config.resourcePack() === ResourcePack.HUB &&
            this.config.selectedHubPack() === internalName
        );
    }

    async reloadPack(): Promise<void> {
        if (this.reloadTimer) clearTimeout(this.reloadTimer);
        this.reloadTimer = undefined;
        await this.reload();
    }

    // ----- Load / apply ------------------------------------------------------------------

    private scheduleReload(): void {
        if (!this.isStarted()) return;
        if (this.reloadTimer) clearTimeout(this.reloadTimer);
        this.reloadTimer = setTimeout(() => {
            this.reloadTimer = undefined;
            void this.reload();
        }, 30);
    }

    private resolveActiveBaseUrl(): string {
        let url = "";
        switch (this.config.resourcePack()) {
            case ResourcePack.FIRST:
                url = this.config.resourcePackPath();
                break;
            case ResourcePack.SECOND:
                url = this.config.resourcePack2Path();
                break;
            case ResourcePack.THIRD:
                url = this.config.resourcePack3Path();
                break;
            case ResourcePack.HUB: {
                const selected = this.config.selectedHubPack();
                const pack = this.getHubManifest().find((entry) => entry.internalName === selected);
                url = pack ? `${HUB_RAW_BASE}/${pack.commit}` : "";
                break;
            }
        }
        return normalizePackUrl(url ?? "");
    }

    private async reload(): Promise<void> {
        const token = ++this.loadToken;
        this.resetWidgets();
        this.resetSprites();
        this.widgetOverrides = new Map();
        this.loadedPack = undefined;
        this.spriteCount = 0;

        const baseUrl = this.resolveActiveBaseUrl();
        this.activeBaseUrl = baseUrl;
        if (!baseUrl) {
            this.status =
                this.config.resourcePack() === ResourcePack.HUB
                    ? "Select a pack from the hub pack list"
                    : "No resource pack selected";
            this.notify();
            return;
        }

        this.status = "Loading resource pack...";
        this.notify();
        try {
            const { pack, missingPacks } = await fetchPack(baseUrl, (url) => this.fetchText(url));
            if (token !== this.loadToken) return;
            if (!pack || missingPacks) {
                this.status = `No pack files found at ${baseUrl}`;
                this.notify();
                return;
            }
            this.loadedPack = pack;
            this.widgetOverrides = buildWidgetOverrides(pack.sources, pack.overrides);
            this.applyAllWidgetOverrides();
            await this.applySprites(pack, token);
            if (token !== this.loadToken) return;
            this.status = "Resource pack loaded";
        } catch (error) {
            if (token !== this.loadToken) return;
            this.status = `Failed to load pack: ${error instanceof Error ? error.message : String(error)}`;
            console.warn("[ResourcePacks] load failed", error);
        }
        this.notify();
    }

    private async fetchText(url: string): Promise<string | undefined> {
        try {
            const response = await fetch(url, { cache: "no-store" });
            if (!response.ok) return undefined;
            return await response.text();
        } catch {
            return undefined;
        }
    }

    private applyAllWidgetOverrides(): void {
        const wm = this.osrsClient.widgetManager;
        if (!wm) return;
        for (const list of this.widgetOverrides.values()) {
            for (const override of list) {
                applyWidgetOverride(wm, this.client, override, this.savedWidgets);
            }
        }
    }

    private resetWidgets(): void {
        resetWidgetOverrides(this.osrsClient.widgetManager, this.savedWidgets);
    }

    private resetSprites(): void {
        for (const id of this.appliedSpriteIds) removeSpriteOverride(id);
        this.appliedSpriteIds.clear();
    }

    private async listPackFiles(baseUrl: string): Promise<string[] | undefined> {
        const gh = parseRawGithub(baseUrl);
        if (gh) {
            const cacheKey = `resourcepacks.files.${gh.owner}/${gh.repo}@${gh.ref}/${gh.prefix}`;
            let cached: string | undefined;
            try {
                cached =
                    typeof window !== "undefined"
                        ? window.localStorage.getItem(cacheKey) ?? undefined
                        : undefined;
            } catch {
                cached = undefined;
            }
            if (cached) {
                try {
                    const parsed = JSON.parse(cached);
                    if (Array.isArray(parsed)) return parsed as string[];
                } catch {
                    // Ignore a broken cache entry.
                }
            }
            try {
                const api = `https://api.github.com/repos/${gh.owner}/${gh.repo}/git/trees/${encodeURIComponent(
                    gh.ref,
                )}?recursive=1`;
                const response = await fetch(api, {
                    headers: { Accept: "application/vnd.github+json" },
                });
                if (response.ok) {
                    const json = (await response.json()) as {
                        tree?: Array<{ path?: string; type?: string }>;
                    };
                    const entries = (json.tree ?? [])
                        .filter((entry) => entry.type === "blob" && typeof entry.path === "string")
                        .map((entry) => entry.path as string);
                    const prefix = gh.prefix ? `${gh.prefix}/` : "";
                    const relative = entries
                        .filter((path) => path.startsWith(prefix))
                        .map((path) => path.slice(prefix.length));
                    if (relative.length > 0) {
                        try {
                            if (typeof window !== "undefined") {
                                window.localStorage.setItem(cacheKey, JSON.stringify(relative));
                            }
                        } catch {
                            // Cache is optional.
                        }
                        return relative;
                    }
                }
            } catch {
                // Fall through to files.txt.
            }
        }

        const listText = await this.fetchText(`${baseUrl}/files.txt`);
        if (listText !== undefined) {
            return listText
                .split(/\r?\n/)
                .map((line) => line.trim())
                .filter((line) => line.length > 0 && !line.startsWith("#"));
        }
        return undefined;
    }

    private async applySprites(pack: LoadedPack, token: number): Promise<void> {
        const files = await this.listPackFiles(pack.baseUrl);
        if (token !== this.loadToken) return;
        if (!files) {
            console.warn(
                "[ResourcePacks] no sprite file list available (GitHub tree API or files.txt)",
            );
            return;
        }

        const allowSpellsPrayers = this.config.allowSpellsPrayers();
        const explicitUrls = new Map<number, string>();
        const explicitIds = new Set<number>();

        for (const relativePath of files) {
            if (token !== this.loadToken) return;
            const lower = relativePath.replace(/^\.?\//, "").toLowerCase();
            if (!lower.endsWith(".png")) continue;
            const key = lower.slice(0, -4);
            const slash = key.indexOf("/");
            if (slash < 0) continue;
            const folder = key.slice(0, slash);
            if (folder === "cross_sprites" || folder === "login_screen") continue;
            if (!allowSpellsPrayers && (folder.includes("spell") || folder === "prayer")) continue;
            const ids = IDS_BY_PATH.get(key);
            if (!ids) continue;

            const relative = relativePath.replace(/^\.?\//, "");
            const url = `${pack.baseUrl}/${relative
                .split("/")
                .map((part) => encodeURIComponent(part))
                .join("/")}`;
            for (const id of ids) {
                if (id < -200 || SKIPPED_SPRITE_IDS.has(id)) continue;
                this.addSpriteOverrideFromUrl(id, url, token);
                this.appliedSpriteIds.add(id);
                explicitIds.add(id);
                explicitUrls.set(id, url);
                this.spriteCount++;
            }
        }

        for (const [baseId, glowId] of GLOW_BY_BASE) {
            if (token !== this.loadToken) return;
            if (explicitIds.has(glowId) || !explicitIds.has(baseId)) continue;
            const url = explicitUrls.get(baseId);
            if (!url) continue;
            try {
                const dataUrl = await deriveGlowSprite(url);
                if (!dataUrl || token !== this.loadToken) continue;
                addSpriteOverride(glowId, dataUrl);
                this.appliedSpriteIds.add(glowId);
                this.spriteCount++;
            } catch (error) {
                console.warn("[ResourcePacks] failed to derive glow sprite", error);
            }
        }
    }

    // Load the PNG here and pass a data URL to the core override loader. A remote image
    // drawn without CORS taints its canvas, and WebGL then refuses it (SecurityError) and
    // stops drawing the whole UI. A data URL is same-origin, so this also protects clients
    // whose sprite override loader does not set crossOrigin.
    private addSpriteOverrideFromUrl(id: number, url: string, token: number): void {
        if (typeof fetch !== "function" || typeof FileReader === "undefined") {
            addSpriteOverride(id, url);
            return;
        }
        fetch(url)
            .then(async (response) => {
                if (!response.ok) {
                    console.warn(
                        `[ResourcePacks] couldn't load sprite ${id}: ${url} (${response.status})`,
                    );
                    return undefined;
                }
                const blob = await response.blob();
                return await new Promise<string | undefined>((resolve) => {
                    const reader = new FileReader();
                    reader.onload = () =>
                        resolve(typeof reader.result === "string" ? reader.result : undefined);
                    reader.onerror = () => resolve(undefined);
                    reader.readAsDataURL(blob);
                });
            })
            .then((dataUrl) => {
                if (!dataUrl || token !== this.loadToken) return;
                addSpriteOverride(id, dataUrl);
            })
            .catch((error) => {
                console.warn(`[ResourcePacks] couldn't load sprite ${id}: ${url}`, error);
            });
    }

    renderConfigurationPanel(): ReturnType<typeof createElement> {
        return createElement(ResourcePacksPanel, { plugin: this });
    }
}
