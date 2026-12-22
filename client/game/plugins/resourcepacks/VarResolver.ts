/*
 * Port of Resource Packs VarResolver.java (2.1.3).
 * Resolves quoted "${name}" placeholders in pack TOML from interface ids, bundled default
 * variables and the pack's own vars.toml.
 */
import { isTomlTable, type TomlTable, type TomlValue } from "./Toml";

const QUOTED_VAR_PATTERN = /"\$\{([\w.]+)\}"/g;

export class VarResolver {
    private vars = new Map<string, string>();

    constructor(vars?: Record<string, string> | Map<string, string> | null);
    constructor(
        idVars: Record<string, string> | null | undefined,
        defaultVars: TomlTable | null | undefined,
        userVars: TomlTable | null | undefined,
    );
    constructor(
        varsOrId?: Record<string, string> | Map<string, string> | null,
        defaultVars?: TomlTable | null,
        userVars?: TomlTable | null,
    ) {
        if (defaultVars !== undefined || userVars !== undefined || arguments.length >= 3) {
            if (varsOrId) {
                const entries = varsOrId instanceof Map ? [...varsOrId.entries()] : Object.entries(varsOrId);
                for (const [key, value] of entries) this.vars.set(key, value);
            }
            if (defaultVars) this.flattenAndPutAll(defaultVars, "");
            if (userVars) this.flattenAndPutAll(userVars, "");
            return;
        }

        if (!varsOrId) return;
        const entries = varsOrId instanceof Map ? [...varsOrId.entries()] : Object.entries(varsOrId);
        // Upstream's Map constructor resolves each value against the entries stored so far.
        for (const [key, value] of entries) {
            this.vars.set(key, this.resolveValue(value));
        }
    }

    resolve(input: string): string {
        if (!input || this.vars.size === 0) return input;
        return input.replace(QUOTED_VAR_PATTERN, (match, name: string) => {
            const value = this.vars.get(name);
            if (value === undefined) return match;
            const visiting = new Set<string>([name]);
            return this.resolveValueRecursive(value, visiting);
        });
    }

    resolveContent(input: string): string {
        if (!input || this.vars.size === 0) return input;
        const lines = input.split("\n");
        const result: string[] = [];
        for (const rawLine of lines) {
            const line = rawLine.trimEnd();
            const eqIndex = line.indexOf("=");
            if (eqIndex < 0 || line.trimStart().startsWith("#")) {
                result.push(line);
                continue;
            }
            const value = line.substring(eqIndex + 1);
            const resolved = this.resolve(value);
            result.push(resolved === value ? line : line.substring(0, eqIndex + 1) + resolved);
        }
        return result.join("\n");
    }

    resolveValue(input: string): string {
        if (!input || this.vars.size === 0) return input;
        return this.resolveValueRecursive(input, new Set());
    }

    private resolveValueRecursive(input: string, visiting: Set<string>): string {
        if (!input.startsWith("${") || !input.endsWith("}")) return input;
        const varName = input.substring(2, input.length - 1);
        if (!varName) return input;
        const resolved = this.vars.get(varName);
        if (resolved === undefined) return input;
        if (visiting.has(varName)) return input;
        visiting.add(varName);
        const deeplyResolved = this.resolveValueRecursive(resolved, visiting);
        visiting.delete(varName);
        return deeplyResolved;
    }

    private flattenAndPutAll(table: TomlTable, prefix: string): void {
        for (const key of Object.keys(table)) {
            const fullKey = prefix ? `${prefix}.${key}` : key;
            const value: TomlValue = table[key];
            if (isTomlTable(value)) {
                this.flattenAndPutAll(value, fullKey);
            } else {
                this.vars.set(fullKey, this.resolveValue(String(value)));
            }
        }
    }
}
