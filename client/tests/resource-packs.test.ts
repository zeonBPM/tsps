import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { ConfigManager } from "@runelite/client/config/ConfigManager";
import { ResourcePacksPlugin } from "../game/plugins/resourcepacks/ResourcePacksPlugin";
import { join } from "node:path";
import { ResourcePacksConfig, ResourcePack } from "../game/plugins/resourcepacks/ResourcePacksConfig";
import {
    buildLegacyOverrides,
    buildPack,
    normalizePackUrl,
} from "../game/plugins/resourcepacks/PackReader";
import { parseToml, getDotted } from "../game/plugins/resourcepacks/Toml";
import { VarResolver } from "../game/plugins/resourcepacks/VarResolver";
import {
    buildWidgetOverrides,
    applyWidgetOverride,
    resetWidgetOverrides,
} from "../game/plugins/resourcepacks/WidgetOverrides";
import { SPRITE_OVERRIDES } from "../game/plugins/resourcepacks/SpriteOverrides";
import { DEFAULT_SOURCES } from "../game/plugins/resourcepacks/DefaultSources";
import { DEFAULT_VARS } from "../game/plugins/resourcepacks/DefaultVars";
import { PACK_VARS } from "../game/plugins/resourcepacks/PackVars";
import { BACKWARDS_MAP } from "../game/plugins/resourcepacks/BackwardsMap";

// --- Config and registration -------------------------------------------------------------------

assert.equal(ResourcePacksConfig.group, "resourcepacks");
assert.equal(ResourcePacksConfig.items.resourcePack.default, ResourcePack.FIRST);
assert.equal(ResourcePacksConfig.items.resourcePack.enum, ResourcePack);
assert.equal(ResourcePacksConfig.items.allowChatColor.keyName, "allowChatColor");
assert.equal(ResourcePacksConfig.items.allowChatColor.default, false);
assert.equal(ResourcePacksConfig.items.allowSpellsPrayers.default, true);
assert.equal(ResourcePacksConfig.items.allowColorPack.default, false);
assert.equal(ResourcePacksConfig.items.colorPack.default, 0x00000000);
assert.equal(ResourcePacksConfig.items.colorPackOverlay.default, true);
assert.equal(ResourcePacksConfig.items.hubPacks.hidden, true);
assert.equal(ResourcePacksConfig.items.resourcePack2Path.keyName, "resourcePack2Path");
assert.ok(ResourcePacksConfig.sections?.["Resource pack paths"]);
assert.ok(ResourcePacksConfig.sections?.["Experimental options"]?.closedByDefault);

const registry = readFileSync(join(__dirname, "../runelite/client/plugins/index.ts"), "utf8");
const list = registry.slice(registry.indexOf("CORE_PLUGINS"), registry.indexOf("];", registry.indexOf("CORE_PLUGINS")));
assert.match(list, /^\s+ResourcePacksPlugin,$/m, "registered as a core plugin");

// --- Generated data ----------------------------------------------------------------------------

assert.ok(SPRITE_OVERRIDES.length > 2000);
assert.equal(SPRITE_OVERRIDES.find(([id, folder, name]) => folder === "tab" && name === "combat")?.[0], 774);
assert.equal(SPRITE_OVERRIDES.find(([id, folder, name]) => folder === "skill" && name === "attack")?.[0], 197);
assert.ok(SPRITE_OVERRIDES.some(([, folder, name]) => folder === "skill" && name === "attack_glow"));
assert.equal(PACK_VARS.BANKMAIN, "12");
assert.equal(PACK_VARS.BANKSIDE, "15");
assert.equal(BACKWARDS_MAP["bank.menu.border.inner"], "bank_options_border_bank_fillers_inner");
assert.ok(DEFAULT_SOURCES.includes('interface="${BANKMAIN}"'));
assert.ok(DEFAULT_VARS.includes("border_inner=0x474745"));

// --- URL normalization -------------------------------------------------------------------------

assert.equal(
    normalizePackUrl("https://github.com/melkypie/resource-packs/tree/pack-0-dark/"),
    "https://raw.githubusercontent.com/melkypie/resource-packs/pack-0-dark",
);
assert.equal(
    normalizePackUrl("https://github.com/melkypie/resource-packs/tree/abc123/sub/dir"),
    "https://raw.githubusercontent.com/melkypie/resource-packs/abc123/sub/dir",
);
assert.equal(
    normalizePackUrl("https://raw.githubusercontent.com/melkypie/resource-packs/abc123/"),
    "https://raw.githubusercontent.com/melkypie/resource-packs/abc123",
);
assert.equal(normalizePackUrl("  "), "");

// --- TOML and VarResolver ----------------------------------------------------------------------

const parsed = parseToml(`
# comment
title="hi" # trailing
hex=0x75111111
enabled=true
[table]
arr=[1, 2, "x"]
[table.sub]
value=42
[[repeated]]
name="a"
[[repeated]]
name="b"
[quoted]
"key.with.dot"=7
`);
assert.equal(parsed.title, "hi");
assert.equal(parsed.hex, 0x75111111);
assert.equal(parsed.enabled, true);
assert.deepEqual(getDotted(parsed, "table.arr"), [1, 2, "x"]);
assert.equal(getDotted(parsed, "table.sub.value"), 42);
assert.equal((parsed.repeated as any[]).length, 2);
assert.equal((parsed.repeated as any[])[1].name, "b");
assert.equal(getDotted(parsed, "quoted.key\\.with\\.dot"), undefined);

assert.equal(
    new VarResolver({ blue: "0x0000ff" }).resolve('"${blue}"'),
    "0x0000ff",
);
assert.equal(
    new VarResolver({ blue: "0x0000ff" }).resolve('"${unknown}"'),
    '"${unknown}"',
);
const circular = new VarResolver({ a: "${b}", b: "${a}" });
assert.equal(circular.resolveValue("${a}"), "${b}");

const full = new VarResolver(
    { ID: "12" },
    parseToml('[color]\nborder=0x111111'),
    parseToml('[color]\nborder=0x222222\nnested="${color.border}"'),
);
assert.equal(
    full.resolveContent('color="${color.nested}"\ninterface="${ID}"'),
    "color=2236962\ninterface=12",
);

// --- PackReader --------------------------------------------------------------------------------

const legacy = buildLegacyOverrides("bank_options_border_bank_fillers_inner=0x123456\nother=1\n");
assert.match(legacy, /^\[bank\.menu\.border\.inner\]\ncolor=0x123456$/m);

const pack = buildPack("https://example.test/pack", {
    varsToml: '[color]\nborder=0x123456',
    overridesToml: '[bank.menu.border.inner]\ncolor="${color.border}"',
});
assert.equal(getDotted(pack.sources, "bank.interface"), 12, "bundled interface source resolves from PackVars");
assert.equal(getDotted(pack.overrides, "bank.menu.border.inner.color"), 0x123456);
assert.equal(pack.legacyProperties, false);

const legacyPack = buildPack("https://example.test/legacy", {
    colorProperties: "bank_options_border_bank_fillers_inner=0xabcdef",
});
assert.equal(legacyPack.legacyProperties, true);
assert.equal(getDotted(legacyPack.overrides, "bank.menu.border.inner.color"), 0xabcdef);

// --- Widget overrides --------------------------------------------------------------------------

const sources = parseToml(`
[bank]
interface=12
[bank.locked]
children=[2]
scripts=[123]
color=0xFF0000
dynamicChildren=true
[bank.menu]
interface=12
children=[5]
scripts=[1]
color=0x111111
type=3
newType=4
opacity=0
`);
const overrides = parseToml(`
[bank.locked]
color=0x0000FF
[bank.menu]
opacity=100
`);
const widgetOverrides = buildWidgetOverrides(sources, overrides);
assert.equal(widgetOverrides.get(123)?.length, 1);
const lockedOverride = widgetOverrides.get(123)![0];
assert.equal(lockedOverride.interfaceId, 12);
assert.equal(lockedOverride.childId, 2);
assert.equal(lockedOverride.newColor, 0x0000ff);
assert.equal(lockedOverride.allChildren, true);
const menuOverride = widgetOverrides.get(1)![0];
assert.equal(menuOverride.newOpacity, 100);
assert.equal(menuOverride.type, 3);
assert.equal(menuOverride.newType, 4);

const saved = new Map<any, any>();
const parent: any = { uid: (12 << 16) | 2, textColor: 0xffffff };
const childA: any = { uid: 1001, textColor: 0xffffff, type: 3, opacity: 0 };
const childB: any = { uid: 1002, textColor: 0xffffff, type: 3, opacity: 0 };
const invalidated: any[] = [];
const wm: any = {
    getWidgetByUid: (uid: number) => (uid === parent.uid ? parent : undefined),
    getDynamicChildrenByParent: () => [childA, childB],
    invalidateWidgetRender: (node: any) => invalidated.push(node),
};
const client: any = { getVarbitValue: () => 0 };
applyWidgetOverride(wm, client, lockedOverride, saved);
assert.equal(childA.textColor, 0x0000ff);
assert.equal(childB.textColor, 0x0000ff);
assert.equal(parent.textColor, 0xffffff);
resetWidgetOverrides(wm, saved);
assert.equal(childA.textColor, 0xffffff);
assert.equal(childB.textColor, 0xffffff);
assert.equal(saved.size, 0);
assert.ok(invalidated.length >= 2);

// Type, opacity and inherited interface/child fields.
const savedMenu = new Map<any, any>();
const target: any = { uid: (12 << 16) | 5, textColor: 0xffffff, type: 3, opacity: 0 };
wm.getWidgetByUid = (uid: number) => (uid === target.uid ? target : undefined);
applyWidgetOverride(wm, client, menuOverride, savedMenu);
assert.equal(target.textColor, 0xffffff);
assert.equal(target.type, 4, "type override applies");
assert.equal(target.opacity, 100, "opacity override applies");
assert.equal(target.transparency, 100);
assert.equal(target.filled, undefined);
resetWidgetOverrides(wm, savedMenu);
assert.equal(target.type, 3);
assert.equal(target.opacity, 0);
assert.equal(target.transparency, undefined);
assert.equal(target.filled, undefined);

// Varbit gating.
const varbitSources = parseToml(`
[bank.menu]
interface=12
children=[5]
scripts=[2]
color=0x111111
varbit=[1, 2]
varbitValue=[1, 0]
`);
const varbitMap = buildWidgetOverrides(varbitSources, parseToml("[bank.menu]\ncolor=0x222222"));
const varbitSaved = new Map<any, any>();
const varbitClient: any = { getVarbitValue: (id: number) => (id === 1 ? 0 : 0) };
const varbitTarget: any = { uid: (12 << 16) | 5, textColor: 0xffffff };
wm.getWidgetByUid = (uid: number) => (uid === varbitTarget.uid ? varbitTarget : undefined);
applyWidgetOverride(wm, varbitClient, varbitMap.get(2)![0], varbitSaved);
assert.equal(varbitTarget.textColor, 0xffffff, "failed varbit skips the override");
varbitClient.getVarbitValue = () => 0; // still fails first varbit
assert.equal(varbitSaved.size, 0);
varbitClient.getVarbitValue = (id: number) => (id === 1 ? 1 : 0);
applyWidgetOverride(wm, varbitClient, varbitMap.get(2)![0], varbitSaved);
assert.equal(varbitTarget.textColor, 0x222222);

console.log("Resource Packs tests passed");

// --- Plugin load path with mocked fetch --------------------------------------------------------

const storage = new Map<string, string>();
(globalThis as any).window = {
    localStorage: {
        getItem: (key: string) => storage.get(key) ?? null,
        setItem: (key: string, value: string) => { storage.set(key, String(value)); },
        removeItem: (key: string) => { storage.delete(key); },
    },
};
const originalFetch = globalThis.fetch;
const response = (ok: boolean, body = "", status = ok ? 200 : 404): any => ({
    ok,
    status,
    text: async () => body,
    json: async () => JSON.parse(body),
});
globalThis.fetch = (async (input: any) => {
    const url = String(input);
    if (url === "https://example.test/pack/overrides.toml") {
        return response(true, "[bank.menu.border.inner]\ncolor=0x123456\n");
    }
    if (url === "https://example.test/pack/files.txt") {
        return response(true, "tab/combat.png\nskill/attack.png\n");
    }
    return response(false, "", 404);
}) as any;

async function testPluginLoad(): Promise<void> {
    const configManager = new ConfigManager();
    configManager.setConfigValue(ResourcePacksConfig, "resourcePackPath", "https://example.test/pack");
    const fakeOsrs: any = {
        widgetManager: {
            getWidgetByUid: () => undefined,
            getDynamicChildrenByParent: () => [],
            invalidateWidgetRender: () => {},
        },
    };
    const fakeClient: any = { getVarbitValue: () => 0 };
    const plugin = new ResourcePacksPlugin(fakeOsrs, fakeClient, configManager);
    assert.equal(plugin.getPath(0), "https://example.test/pack");
    await plugin.reloadPack();
    assert.equal(plugin.getStatus(), "Resource pack loaded");
    assert.equal(plugin.getActiveBaseUrl(), "https://example.test/pack");
    assert.match(plugin.getPackDetail(), /^2 sprites, \d+ widget overrides on \d+ scripts$/);
    globalThis.fetch = originalFetch;
    assert.ok(plugin.getVersion() > 0);
}

async function main(): Promise<void> {
    await testPluginLoad();
    console.log("Resource Packs tests passed");
}

main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
});
