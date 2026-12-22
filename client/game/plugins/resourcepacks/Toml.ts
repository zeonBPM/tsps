/*
 * Minimal TOML reader for Resource Packs files (2.1.3).
 * Supports the subset the upstream overrides.toml / vars.toml / chat_colors.toml use:
 * tables, arrays of tables, dotted keys, basic and literal strings, integers (decimal/hex),
 * booleans, arrays and inline tables.
 */
export type TomlValue = string | number | boolean | TomlArray | TomlTable;

export interface TomlArray extends Array<TomlValue> {}

export interface TomlTable {
    [key: string]: TomlValue;
}

function isTable(value: TomlValue | undefined): value is TomlTable {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

function stripComment(line: string): string {
    let inBasic = false;
    let inLiteral = false;
    let escaped = false;
    for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (inBasic) {
            if (escaped) escaped = false;
            else if (ch === "\\") escaped = true;
            else if (ch === '"') inBasic = false;
            continue;
        }
        if (inLiteral) {
            if (ch === "'") inLiteral = false;
            continue;
        }
        if (ch === '"') inBasic = true;
        else if (ch === "'") inLiteral = true;
        else if (ch === "#") return line.slice(0, i);
    }
    return line;
}

function splitTopLevel(text: string, separator: string): string[] {
    const parts: string[] = [];
    let start = 0;
    let depth = 0;
    let inBasic = false;
    let inLiteral = false;
    let escaped = false;
    for (let i = 0; i < text.length; i++) {
        const ch = text[i];
        if (inBasic) {
            if (escaped) escaped = false;
            else if (ch === "\\") escaped = true;
            else if (ch === '"') inBasic = false;
            continue;
        }
        if (inLiteral) {
            if (ch === "'") inLiteral = false;
            continue;
        }
        if (ch === '"') inBasic = true;
        else if (ch === "'") inLiteral = true;
        else if (ch === "[" || ch === "{") depth++;
        else if (ch === "]" || ch === "}") depth--;
        else if (ch === separator && depth === 0) {
            parts.push(text.slice(start, i));
            start = i + 1;
        }
    }
    parts.push(text.slice(start));
    return parts;
}

function parseKeyPath(text: string): string[] {
    return splitTopLevel(text, ".")
        .map((part) => part.trim())
        .map((part) => {
            if (part.startsWith('"') && part.endsWith('"')) return parseBasicString(part);
            if (part.startsWith("'") && part.endsWith("'")) return part.slice(1, -1);
            return part;
        })
        .filter((part) => part.length > 0);
}

function parseBasicString(token: string): string {
    let out = "";
    for (let i = 1; i < token.length - 1; i++) {
        const ch = token[i];
        if (ch !== "\\") {
            out += ch;
            continue;
        }
        i++;
        const next = token[i];
        switch (next) {
            case "n":
                out += "\n";
                break;
            case "t":
                out += "\t";
                break;
            case "r":
                out += "\r";
                break;
            case '"':
                out += '"';
                break;
            case "\\":
                out += "\\";
                break;
            case "u":
                out += String.fromCharCode(parseInt(token.slice(i + 1, i + 5), 16));
                i += 4;
                break;
            case "U":
                out += String.fromCodePoint(parseInt(token.slice(i + 1, i + 9), 16));
                i += 8;
                break;
            default:
                out += next;
        }
    }
    return out;
}

function parseValue(raw: string): TomlValue {
    const text = raw.trim();
    if (text.startsWith('"') && text.endsWith('"')) return parseBasicString(text);
    if (text.startsWith("'") && text.endsWith("'")) return text.slice(1, -1);
    if (text === "true") return true;
    if (text === "false") return false;
    if (text.startsWith("[")) {
        const inner = text.slice(1, -1).trim();
        if (!inner) return [];
        return splitTopLevel(inner, ",")
            .map((part) => part.trim())
            .filter((part) => part.length > 0)
            .map(parseValue);
    }
    if (text.startsWith("{")) {
        const table: TomlTable = {};
        const inner = text.slice(1, -1).trim();
        if (inner) {
            for (const part of splitTopLevel(inner, ",")) {
                const eq = part.indexOf("=");
                if (eq < 0) continue;
                setDotted(table, parseKeyPath(part.slice(0, eq)), parseValue(part.slice(eq + 1)));
            }
        }
        return table;
    }
    const numeric = text.replace(/_/g, "");
    if (/^[+-]?(?:0x[0-9a-fA-F]+|0o[0-7]+|0b[01]+|\d+)$/.test(numeric)) return Number(numeric);
    return text;
}

function setDotted(target: TomlTable, path: string[], value: TomlValue): void {
    let current = target;
    for (let i = 0; i < path.length - 1; i++) {
        const key = path[i];
        const existing = current[key];
        if (Array.isArray(existing) && existing.length > 0 && isTable(existing[existing.length - 1])) {
            current = existing[existing.length - 1] as TomlTable;
            continue;
        }
        if (!isTable(existing)) current[key] = {};
        current = current[key] as TomlTable;
    }
    const last = path[path.length - 1];
    if (last !== undefined) current[last] = value;
}

function descend(parent: TomlTable, path: string[], create: boolean): TomlTable | undefined {
    let current = parent;
    for (const key of path) {
        const existing = current[key];
        if (Array.isArray(existing)) {
            const last = existing[existing.length - 1];
            if (!isTable(last)) {
                const created: TomlTable = {};
                existing.push(created);
                current = created;
            } else {
                current = last;
            }
        } else if (isTable(existing)) {
            current = existing;
        } else if (create) {
            const created: TomlTable = {};
            current[key] = created;
            current = created;
        } else {
            return undefined;
        }
    }
    return current;
}

export function parseToml(input: string): TomlTable {
    const root: TomlTable = {};
    let current = root;
    const lines = input.replace(/\r\n?/g, "\n").split("\n");

    for (let index = 0; index < lines.length; index++) {
        let line = stripComment(lines[index]).trim();
        if (!line) continue;

        if (line.startsWith("[[") && line.endsWith("]]")) {
            const path = parseKeyPath(line.slice(2, -2));
            if (path.length === 0) continue;
            const parentPath = path.slice(0, -1);
            const last = path[path.length - 1];
            const parent = descend(root, parentPath, true)!;
            let array = parent[last];
            if (!Array.isArray(array)) {
                array = [];
                parent[last] = array;
            }
            const created: TomlTable = {};
            array.push(created);
            current = created;
            continue;
        }

        if (line.startsWith("[") && line.endsWith("]")) {
            const path = parseKeyPath(line.slice(1, -1));
            if (path.length === 0) continue;
            const parentPath = path.slice(0, -1);
            const last = path[path.length - 1];
            const parent = descend(root, parentPath, true)!;
            const existing = parent[last];
            if (isTable(existing)) {
                current = existing;
            } else if (Array.isArray(existing) && existing.length > 0 && isTable(existing[existing.length - 1])) {
                current = existing[existing.length - 1] as TomlTable;
            } else {
                const created: TomlTable = {};
                parent[last] = created;
                current = created;
            }
            continue;
        }

        const parts = splitTopLevel(line, "=");
        if (parts.length < 2) continue;
        const keyText = parts[0].trim();
        let valueText = parts.slice(1).join("=").trim();

        // A value may span lines when an array stays open.
        while (valueText.startsWith("[") && !balanced(valueText) && index + 1 < lines.length) {
            index++;
            valueText += "\n" + stripComment(lines[index]).trim();
        }

        const path = parseKeyPath(keyText);
        if (path.length === 0) continue;
        setDotted(current, path, parseValue(valueText));
    }

    return root;
}

function balanced(text: string): boolean {
    let depth = 0;
    let inBasic = false;
    let inLiteral = false;
    let escaped = false;
    for (let i = 0; i < text.length; i++) {
        const ch = text[i];
        if (inBasic) {
            if (escaped) escaped = false;
            else if (ch === "\\") escaped = true;
            else if (ch === '"') inBasic = false;
            continue;
        }
        if (inLiteral) {
            if (ch === "'") inLiteral = false;
            continue;
        }
        if (ch === '"') inBasic = true;
        else if (ch === "'") inLiteral = true;
        else if (ch === "[") depth++;
        else if (ch === "]") depth--;
    }
    return depth <= 0;
}

/** Reads a nested value from a parsed table using an upstream dotted key. */
export function getDotted(table: TomlTable | TomlValue | undefined, dottedKey: string): TomlValue | undefined {
    if (!isTable(table)) return undefined;
    const parts = dottedKey.split(".");
    let current: TomlValue | undefined = table;
    for (const part of parts) {
        if (!isTable(current)) return undefined;
        current = current[part];
    }
    return current;
}

export function asTable(value: TomlValue | undefined): TomlTable | undefined {
    return isTable(value) ? value : undefined;
}

export function isTomlTable(value: TomlValue | undefined): value is TomlTable {
    return isTable(value);
}
