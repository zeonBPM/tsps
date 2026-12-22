/*
 * Port of Resource Packs 2.1.3 WidgetPropertiesOverride.java / WidgetOverride.java (BSD-2-Clause).
 * Copyright (c) 2025, Ron Young <https://github.com/raiyni>
 * Copyright (c) 2026, Alex Bristow <https://github.com/abristow3>
 * See LICENSE in this directory.
 */
import type { Client } from "@runelite/api/Client";
import type { WidgetNode } from "../../../widgets/WidgetNode";
import type { WidgetManager } from "../../../widgets/WidgetManager";
import { getDotted, isTomlTable, type TomlTable, type TomlValue } from "./Toml";

export interface VarbitMatcher {
    varbit: number;
    value: number;
}

export interface WidgetOverride {
    name: string;
    script: number;
    interfaceId: number;
    childId: number;
    type: number;
    newType: number;
    opacity: number;
    newOpacity: number;
    color: number;
    newColor: number;
    varbits: VarbitMatcher[];
    dynamicChildren: number[];
    allChildren: boolean;
    activeWidget: boolean;
    explicit: boolean;
}

export type WidgetOverrideMap = Map<number, WidgetOverride[]>;

function createOverride(name: string): WidgetOverride {
    return {
        name,
        script: -1,
        interfaceId: -1,
        childId: -1,
        type: -1,
        newType: -1,
        opacity: -1,
        newOpacity: -1,
        color: -1,
        newColor: -1,
        varbits: [],
        dynamicChildren: [],
        allChildren: false,
        activeWidget: false,
        explicit: false,
    };
}

function cloneOverride(source: WidgetOverride): WidgetOverride {
    return {
        ...source,
        varbits: source.varbits.map((matcher) => ({ ...matcher })),
        dynamicChildren: [...source.dynamicChildren],
    };
}

function asInt(value: TomlValue | undefined): number | undefined {
    return typeof value === "number" && Number.isFinite(value) ? Math.trunc(value) : undefined;
}

function numericArray(value: TomlValue | undefined): number[] | undefined {
    if (!Array.isArray(value)) return undefined;
    const numbers = value.map(asInt);
    if (numbers.some((entry) => entry === undefined)) return undefined;
    return numbers as number[];
}

function overrideNumber(overrides: TomlTable, path: string, key: string): number | undefined {
    const value = getDotted(overrides, path ? `${path}.${key}` : key);
    return asInt(value);
}

function isValid(node: WidgetOverride): boolean {
    return node.script > -1 && node.interfaceId > -1 && node.childId > -1 && node.color > -1;
}

function applySourceProperties(node: WidgetOverride, source: TomlTable, overrides: TomlTable): void {
    const iface = asInt(source.interface);
    if (iface !== undefined) {
        node.interfaceId = iface;
        delete source.interface;
    }

    if (Object.prototype.hasOwnProperty.call(source, "color")) {
        const color = asInt(source.color);
        delete source.color;
        if (color === undefined) return;
        const replacement = overrideNumber(overrides, node.name, "color");
        if (replacement !== undefined) {
            node.newColor = replacement;
        } else if (node.color === node.newColor) {
            node.newColor = color;
        }
        node.color = color;
    }

    if (Object.prototype.hasOwnProperty.call(source, "type")) {
        const type = asInt(source.type);
        delete source.type;
        if (type !== undefined) {
            node.type = type;
            if (Object.prototype.hasOwnProperty.call(source, "newType")) {
                const newType = asInt(source.newType);
                delete source.newType;
                if (newType !== undefined) node.newType = newType;
            }
        }
    }

    if (Object.prototype.hasOwnProperty.call(source, "opacity")) {
        const opacity = asInt(source.opacity);
        delete source.opacity;
        if (opacity === undefined) return;
        node.opacity = opacity;
        const replacement = overrideNumber(overrides, node.name, "opacity");
        node.newOpacity = replacement !== undefined ? replacement : opacity;
    }

    if (Object.prototype.hasOwnProperty.call(source, "explicit")) {
        node.explicit = true;
        delete source.explicit;
    }

    if (Object.prototype.hasOwnProperty.call(source, "activeWidget")) {
        node.activeWidget = true;
        delete source.activeWidget;
    }
}

function walkChildren(
    parent: WidgetOverride,
    source: TomlTable,
    overrides: TomlTable,
    result: WidgetOverrideMap,
): WidgetOverride {
    const map: TomlTable = { ...source };
    const node = cloneOverride(parent);
    applySourceProperties(node, map, overrides);

    if (Object.prototype.hasOwnProperty.call(map, "scripts")) {
        const scripts = numericArray(map.scripts);
        delete map.scripts;
        if (scripts) {
            for (const script of scripts) {
                const cloned: TomlTable = { ...map };
                walkChildren({ ...cloneOverride(node), script }, cloned, overrides, result);
            }
        }
        return parent;
    }

    if (Object.prototype.hasOwnProperty.call(map, "varbit")) {
        const varbit = map.varbit;
        delete map.varbit;
        const varbitValue = map.varbitValue;
        delete map.varbitValue;
        if (typeof varbit === "number") {
            const value = asInt(varbitValue);
            if (value !== undefined) node.varbits = [{ varbit: Math.trunc(varbit), value }];
        } else if (Array.isArray(varbit)) {
            const varbits = numericArray(varbit);
            const values = numericArray(varbitValue);
            if (varbits && values && varbits.length === values.length) {
                node.varbits = varbits.map((id, index) => ({ varbit: id, value: values[index] }));
            }
        }
    }

    if (Object.prototype.hasOwnProperty.call(map, "children")) {
        const children = numericArray(map.children);
        delete map.children;
        if (children) {
            for (const child of children) {
                const cloned: TomlTable = { ...map };
                walkChildren({ ...cloneOverride(node), childId: child }, cloned, overrides, result);
            }
        }
        delete map.dynamicChildren;
    }

    const tableKeys = Object.keys(map).filter((key) => {
        const value = map[key];
        return (
            (isTomlTable(value) || Array.isArray(value)) &&
            key !== "dynamicChildren" &&
            key !== "children" &&
            key !== "scripts"
        );
    });

    for (const key of tableKeys) {
        const value = map[key];
        delete map[key];
        const childName = `${node.name}.${key}`;
        if (isTomlTable(value)) {
            walkChildren({ ...cloneOverride(node), name: childName }, value, overrides, result);
        } else if (Array.isArray(value) && value.length > 0 && isTomlTable(value[0])) {
            for (const entry of value) {
                if (isTomlTable(entry)) {
                    walkChildren({ ...cloneOverride(node), name: childName }, entry, overrides, result);
                }
            }
        }
    }

    if (Object.prototype.hasOwnProperty.call(map, "dynamicChildren")) {
        const dynamicChildren = map.dynamicChildren;
        if (Array.isArray(dynamicChildren)) {
            const numbers = numericArray(dynamicChildren);
            if (numbers) node.dynamicChildren = numbers;
        } else if (typeof dynamicChildren === "boolean") {
            node.allChildren = dynamicChildren;
        }
    }

    if (Object.prototype.hasOwnProperty.call(map, "skip")) return parent;

    if (isValid(node)) {
        const list = result.get(node.script);
        if (list) list.push(node);
        else result.set(node.script, [node]);
    }

    return parent;
}

/** Builds the script-id -> widget overrides map from bundled sources and a pack's overrides.toml. */
export function buildWidgetOverrides(sources: TomlTable, overrides: TomlTable): WidgetOverrideMap {
    const result: WidgetOverrideMap = new Map();
    for (const key of Object.keys(sources)) {
        const table = sources[key];
        if (isTomlTable(table)) {
            walkChildren(createOverride(key), table, overrides, result);
        }
    }
    return result;
}

interface SavedWidget {
    textColor?: number;
    opacity?: number;
    transparency?: number;
    type?: number;
    filled?: boolean;
}

function widgetOpacity(widget: WidgetNode): number {
    return (widget.transparency ?? widget.opacity ?? 0) | 0;
}

function matchesVarbits(client: Client, override: WidgetOverride): boolean {
    if (override.varbits.length === 0) return true;
    for (const matcher of override.varbits) {
        if (client.getVarbitValue(matcher.varbit) !== matcher.value) return false;
    }
    return true;
}

function typeMismatch(override: WidgetOverride, widget: WidgetNode): boolean {
    return (
        override.type > -1 &&
        widget.type !== override.type &&
        override.newType !== widget.type
    );
}

function explicitMismatch(override: WidgetOverride, widget: WidgetNode): boolean {
    return (
        override.explicit &&
        (widget.textColor !== override.color ||
            (override.type > -1 && widget.type !== override.type) ||
            (override.opacity > -1 && widgetOpacity(widget) !== override.opacity))
    );
}

function applyWidgetProperties(
    wm: WidgetManager,
    widget: WidgetNode,
    override: WidgetOverride,
    saved: Map<WidgetNode, SavedWidget>,
    client: Client,
): void {
    // RuneLite only changes widgets that carry a text colour; TSPS leaves it undefined otherwise.
    if (widget.textColor === undefined || widget.textColor === -1) return;
    if (widget.textColor === override.newColor) return;
    if (!matchesVarbits(client, override)) return;
    if (typeMismatch(override, widget)) return;
    if (explicitMismatch(override, widget)) return;
    // RuneLite's activeWidget targets the widget the running script last set. TSPS has no
    // getScriptActiveWidget, so those overrides are skipped (listed in README).
    if (override.activeWidget) return;

    if (!saved.has(widget)) {
        saved.set(widget, {
            textColor: widget.textColor,
            opacity: widget.opacity,
            transparency: widget.transparency,
            type: widget.type,
            filled: widget.filled,
        });
    }

    let changed = false;
    if (override.color !== override.newColor && override.newColor > -1) {
        widget.textColor = override.newColor;
        changed = true;
    }
    if (override.newOpacity > -1) {
        // Upstream opacity values use the cache scale (0 opaque, 255 transparent).
        // TSPS draws from transparency first, and also stores cache opacity.
        widget.transparency = override.newOpacity;
        widget.opacity = override.newOpacity;
        changed = true;
    }
    if (override.newType > -1) {
        widget.type = override.newType;
        if (override.newType === 3) widget.filled = true;
        changed = true;
    }
    if (changed) wm.invalidateWidgetRender(widget);
}

export function applyWidgetOverride(
    wm: WidgetManager | undefined,
    client: Client,
    override: WidgetOverride,
    saved: Map<WidgetNode, SavedWidget>,
): void {
    if (!wm) return;
    const widgetToOverride = wm.getWidgetByUid(((override.interfaceId << 16) | override.childId) | 0);
    if (!widgetToOverride) return;

    if (override.dynamicChildren.length > 0) {
        const dynamic = wm.getDynamicChildrenByParent(widgetToOverride);
        for (let arrayId of override.dynamicChildren) {
            const length = dynamic.length;
            if (arrayId < 0) arrayId = length - -arrayId;
            const arrayWidget = arrayId >= 0 ? dynamic[arrayId] : undefined;
            if (!arrayWidget) continue;
            applyWidgetProperties(wm, arrayWidget, override, saved, client);
        }
    } else if (override.allChildren) {
        for (const child of wm.getDynamicChildrenByParent(widgetToOverride)) {
            applyWidgetProperties(wm, child, override, saved, client);
        }
    } else {
        applyWidgetProperties(wm, widgetToOverride, override, saved, client);
    }
}

export function resetWidgetOverrides(
    wm: WidgetManager | undefined,
    saved: Map<WidgetNode, SavedWidget>,
): void {
    for (const [widget, original] of saved) {
        if (original.textColor === undefined) delete widget.textColor;
        else widget.textColor = original.textColor;
        if (original.opacity === undefined) delete widget.opacity;
        else widget.opacity = original.opacity;
        if (original.transparency === undefined) delete widget.transparency;
        else widget.transparency = original.transparency;
        if (original.type === undefined) delete widget.type;
        else widget.type = original.type;
        if (original.filled === undefined) delete widget.filled;
        else widget.filled = original.filled;
        wm?.invalidateWidgetRender(widget);
    }
    saved.clear();
}
