/*
 * Ported from Resource Packs 2.1.3 PackReader.java / VarResolver usage (BSD-2-Clause).
 * Copyright (c) 2026, Ron Young <https://github.com/raiyni>
 * See LICENSE in this directory.
 *
 * The client runs in a browser, so a pack is loaded from a URL instead of a local directory.
 */
import { BACKWARDS_MAP } from "./BackwardsMap";
import { DEFAULT_SOURCES } from "./DefaultSources";
import { DEFAULT_VARS } from "./DefaultVars";
import { PACK_VARS } from "./PackVars";
import { parseToml, type TomlTable } from "./Toml";
import { VarResolver } from "./VarResolver";

export interface PackTexts {
    varsToml?: string;
    overridesToml?: string;
    chatColorsToml?: string;
    colorProperties?: string;
}

export interface LoadedPack {
    baseUrl: string;
    vars: TomlTable;
    sources: TomlTable;
    overrides: TomlTable;
    chatColors: TomlTable;
    legacyProperties: boolean;
}

/** Turns a GitHub tree/blob URL into a raw.githubusercontent.com base URL. */
export function normalizePackUrl(input: string): string {
    let url = input.trim().replace(/\/+$/, "");
    if (!url) return "";
    try {
        const parsed = new URL(url);
        if (parsed.hostname === "github.com") {
            const parts = parsed.pathname.split("/").filter(Boolean);
            if (parts.length >= 4 && (parts[2] === "tree" || parts[2] === "blob")) {
                const [owner, repo, kind, ref, ...rest] = parts;
                let sub = rest;
                if (kind === "blob") sub = rest.slice(0, -1);
                const rawPath = [owner, repo, ref, ...sub].map(encodeURIComponent).join("/");
                return `https://raw.githubusercontent.com/${rawPath}`;
            }
        }
        if (parsed.hostname === "raw.githubusercontent.com") {
            // Keep the raw path as-is.
            return url;
        }
    } catch {
        // Not a URL; returned unchanged so validation can fail visibly.
    }
    return url;
}

function parseProperties(input: string): Map<string, string> {
    const properties = new Map<string, string>();
    for (const rawLine of input.replace(/\r\n?/g, "\n").split("\n")) {
        const line = rawLine.trim();
        if (!line || line.startsWith("#") || line.startsWith("!")) continue;
        const eq = line.indexOf("=");
        if (eq < 0) continue;
        properties.set(line.slice(0, eq).trim(), line.slice(eq + 1).trim());
    }
    return properties;
}

/** Upstream PackReader.getOverrides fallback: color.properties + backwards-map.properties. */
export function buildLegacyOverrides(colorProperties: string): string {
    const properties = parseProperties(colorProperties);
    const lines: string[] = [];
    for (const [section, oldKey] of Object.entries(BACKWARDS_MAP)) {
        const value = properties.get(oldKey);
        if (value !== undefined) {
            lines.push(`[${section}]`);
            lines.push(`color=${value}`);
        }
    }
    return lines.join("\n");
}

/** Pure part of PackReader.build(), given the files fetched for a pack URL. */
export function buildPack(baseUrl: string, texts: PackTexts): LoadedPack {
    const defaultVars = parseToml(DEFAULT_VARS);
    const userVars = texts.varsToml ? parseToml(texts.varsToml) : {};
    const defaultResolver = new VarResolver(PACK_VARS, defaultVars, null);
    const fullResolver = new VarResolver(PACK_VARS, defaultVars, userVars);

    let overridesSource = texts.overridesToml ?? "";
    let legacyProperties = false;
    if (!texts.overridesToml && texts.colorProperties) {
        overridesSource = buildLegacyOverrides(texts.colorProperties);
        legacyProperties = true;
    }

    return {
        baseUrl,
        vars: userVars,
        sources: parseToml(defaultResolver.resolveContent(DEFAULT_SOURCES)),
        overrides: parseToml(fullResolver.resolveContent(overridesSource)),
        chatColors: parseToml(fullResolver.resolveContent(texts.chatColorsToml ?? "")),
        legacyProperties,
    };
}

export type FetchText = (url: string) => Promise<string | undefined>;

/** Fetches the optional pack files and builds the pack model. Missing files are skipped. */
export async function fetchPack(
    baseUrl: string,
    fetchText: FetchText,
): Promise<{ pack?: LoadedPack; missingPacks: boolean }> {
    const base = normalizePackUrl(baseUrl);
    if (!base) return { missingPacks: false };
    const [overridesToml, varsToml, chatColorsToml, colorProperties] = await Promise.all([
        fetchText(`${base}/overrides.toml`),
        fetchText(`${base}/vars.toml`),
        fetchText(`${base}/chat_colors.toml`),
        fetchText(`${base}/color.properties`),
    ]);
    if (
        overridesToml === undefined &&
        varsToml === undefined &&
        chatColorsToml === undefined &&
        colorProperties === undefined
    ) {
        return { missingPacks: true };
    }
    return {
        pack: buildPack(base, { overridesToml, varsToml, chatColorsToml, colorProperties }),
        missingPacks: false,
    };
}
