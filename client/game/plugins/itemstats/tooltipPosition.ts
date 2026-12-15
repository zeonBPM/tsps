import { ClientState } from "../../ClientState";
import { FONT_BOLD_12 } from "../../../ui/fonts";

/** Place a tooltip in renderer-canvas pixels relative to the pointer. */
const itemStatsTooltipBounds = new WeakMap<object, { x: number; y: number; w: number; h: number }>();

/** Stores the Item Stats panel bounds so another tooltip can avoid covering it. */
export function setItemStatsTooltipBounds(owner: object, bounds: { x: number; y: number; w: number; h: number } | undefined): void {
    if (bounds) itemStatsTooltipBounds.set(owner, bounds);
    else itemStatsTooltipBounds.delete(owner);
}

export function getItemStatsTooltipBounds(owner: object): { x: number; y: number; w: number; h: number } | undefined {
    return itemStatsTooltipBounds.get(owner);
}

export function scaleTooltipRect(
    rect: { x: number; y: number; w: number; h: number },
    scale: number | { x: number; y: number },
): { x: number; y: number; w: number; h: number } {
    const scaleX = typeof scale === "number" ? scale : scale.x;
    const scaleY = typeof scale === "number" ? scale : scale.y;
    return { x: rect.x * scaleX, y: rect.y * scaleY, w: rect.w * scaleX, h: rect.h * scaleY };
}

/** Returns the active spell action or the current menu action. */
export function currentInteractionActionText(client: any): string {
    if (ClientState.isSpellSelected) {
        const spellName = selectedSpellDisplayName();
        if (spellName) return `${cleanActionText(ClientState.selectedSpellActionName) || "Cast"} ${spellName}`;
    }
    const entries: any[] = Array.isArray(client?.menuActiveSimpleEntries) ? client.menuActiveSimpleEntries : [];
    const topEntry = entries.find((entry) => String(entry?.option ?? "").trim() &&
        String(entry.option).trim().toLowerCase() !== "cancel");
    return topEntry
        ? `${cleanActionText(topEntry.option)} ${cleanActionText(topEntry.target ?? "")}`.trim()
        : "";
}

export function isHighAlchemySpellSelected(): boolean {
    if (!ClientState.isSpellSelected) return false;
    return [
        ClientState.selectedSpellName,
        ClientState.selectedSpellSourceWidget?.opBase,
        ClientState.selectedSpellSourceWidget?.dataText,
        ClientState.selectedSpellSourceWidget?.name,
        ClientState.selectedSpellSourceWidget?.text,
    ].some((candidate) => normalizeText(String(candidate ?? "")).includes("high level alchemy"));
}

function selectedSpellDisplayName(): string {
    for (const candidate of [
        ClientState.selectedSpellName,
        ClientState.selectedSpellSourceWidget?.opBase,
        ClientState.selectedSpellSourceWidget?.dataText,
        ClientState.selectedSpellSourceWidget?.name,
        ClientState.selectedSpellSourceWidget?.text,
    ]) {
        const clean = cleanActionText(candidate);
        if (clean) return clean;
    }
    return "";
}

export { positionTooltip } from "../../../widgets/TooltipLayout";

/** Conservative two-line reserve based on the cache mouseover widget's observed placement. */
export function fallbackInteractionBounds(
    pointerX: number,
    pointerY: number,
    canvasWidth: number,
    canvasHeight: number,
    scale: number | { x: number; y: number } = 1,
    scaleYInput?: number,
): { x: number; y: number; w: number; h: number } {
    const scaleX = typeof scale === "number" ? scale : scale.x;
    const scaleY = scaleYInput ?? (typeof scale === "number" ? scale : scale.y);
    const w = Math.max(1, Math.min(240 * scaleX, canvasWidth));
    const h = Math.max(1, Math.min(52 * scaleY, canvasHeight));
    return {
        x: Math.max(0, Math.min(canvasWidth - w, pointerX - 24 * scaleX)),
        y: Math.max(0, Math.min(canvasHeight - h, pointerY + 32 * scaleY)),
        w,
        h,
    };
}

export function findInteractionTextBounds(
    widgets: any[],
    actionText: string,
    scale: number | { x: number; y: number } = 1,
): { x: number; y: number; w: number; h: number } | undefined {
    const scaleX = typeof scale === "number" ? scale : scale.x;
    const scaleY = typeof scale === "number" ? scale : scale.y;
    const normalizedAction = normalizeText(actionText);
    if (!normalizedAction) return undefined;
    const seen = new Set<any>();
    const candidates: { text: string; bounds: { x: number; y: number; w: number; h: number } }[] = [];
    const visit = (widget: any, inheritedHidden = false): void => {
        if (!widget || seen.has(widget)) return;
        seen.add(widget);
        const hidden = inheritedHidden || widget.hidden === true || widget.isHidden === true;
        if (!hidden) {
            const text = normalizeText(String(widget.text ?? ""));
            const x = Number(widget._absX), y = Number(widget._absY);
            const w = Number(widget._absWidth), h = Number(widget._absHeight);
            if (text && [x, y, w, h].every(Number.isFinite) && w > 0 && h > 0) {
                candidates.push({ text, bounds: { x, y, w, h } });
            }
        }
        for (const child of widget.children ?? []) visit(child, hidden);
    };
    for (const widget of widgets) visit(widget);
    const action = candidates.find(({ text }) => text.includes(normalizedAction));
    if (!action) return undefined;
    const related = candidates.filter(({ text, bounds }) => text.includes(normalizedAction) ||
        (text.includes("option") && Math.abs(bounds.y - action.bounds.y) <= 80 * scaleY &&
            Math.abs(bounds.x - action.bounds.x) <= 300 * scaleX));
    const left = Math.min(...related.map(({ bounds }) => bounds.x));
    const top = Math.min(...related.map(({ bounds }) => bounds.y));
    const right = Math.max(...related.map(({ bounds }) => bounds.x + bounds.w));
    const bottom = Math.max(...related.map(({ bounds }) => bounds.y + bounds.h));
    return { x: left, y: top, w: right - left, h: bottom - top };
}

/** Bounds of the cache-driven mouseover widget, built by timer script 4725. */
export function findMouseoverTimerBounds(
    timerWidgets: any[],
    getStaticChildren?: (uid: number) => any[],
    scale: number | { x: number; y: number } = 1,
): { x: number; y: number; w: number; h: number } | undefined {
    const scaleX = typeof scale === "number" ? scale : scale.x;
    const scaleY = typeof scale === "number" ? scale : scale.y;
    const timerRoots = timerWidgets.filter((widget) => {
        const onTimerScript = Array.isArray(widget?.onTimer) ? widget.onTimer[0] : widget?.eventHandlers?.onTimer?.scriptId;
        return Number(onTimerScript) === 4725;
    });
    if (timerRoots.length === 0) return undefined;

    const seen = new Set<any>();
    const textBounds: { x: number; y: number; w: number; h: number }[] = [];
    const visit = (widget: any, inheritedHidden = false): void => {
        if (!widget || seen.has(widget)) return;
        seen.add(widget);
        const hidden = inheritedHidden || widget.hidden === true || widget.isHidden === true;
        if (hidden) return;
        const x = Number(widget._absX), y = Number(widget._absY);
        const w = Number(widget._absWidth), h = Number(widget._absHeight);
        if ([x, y, w, h].every(Number.isFinite) && w > 0 && h > 0) {
            const bounds = { x, y, w, h };
            // The bold top-left label shares the timer root but is not part of the pointer box.
            if (widget.fontId !== FONT_BOLD_12 && ((typeof widget.text === "string" && widget.text.trim()) ||
                (typeof widget.text2 === "string" && widget.text2.trim()))) textBounds.push(bounds);
        }
        for (const child of widget.children ?? []) visit(child, hidden);
        if (typeof widget.uid === "number") {
            for (const child of getStaticChildren?.(widget.uid) ?? []) visit(child, hidden);
        }
    };
    for (const root of timerRoots) visit(root);
    // Timer roots often have zero-sized or viewport-sized layout bounds. Only trust
    // measured text children; callers reserve a small area near the pointer otherwise.
    const bounds = textBounds.filter(({ x, y, w, h }) => x >= 0 && y >= 0 && w <= 600 * scaleX && h <= 80 * scaleY);
    if (bounds.length === 0) return undefined;
    const left = Math.min(...bounds.map(({ x }) => x));
    const top = Math.min(...bounds.map(({ y }) => y));
    const right = Math.max(...bounds.map(({ x, w }) => x + w));
    const bottom = Math.max(...bounds.map(({ y, h }) => y + h));
    return { x: left, y: top, w: right - left, h: bottom - top };
}

function normalizeText(text: string): string {
    return text.replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim().toLowerCase();
}

function cleanActionText(text: unknown): string {
    return String(text ?? "").replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim();
}
