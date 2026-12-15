import { wrapTextToWidth } from "../../../widgets/components/TextRenderer";

const EFFECTS_BODY = (84 << 16) | 46;
const EFFECTS_SCROLLBAR = (84 << 16) | 47;
// Cache script 3522 uses this width reduction and these sprites for the effects scrollbar.
const SCROLLBAR_SPACE = 19;
const SCROLLBAR_INIT = 31;
const SCROLLBAR_RESIZE = 72;
const SCROLLBAR_SPRITES = [792, 789, 790, 791, 773, 788];
const AFFIX_LINE_HEIGHT = 14;
const EFFECT_SCRIPTS = new Set([9229, 3517, 3521, 7067]);
type Saved = {
    native: string;
    rendered: string;
    height: number;
    rawHeight: number;
    heightMode: number;
    y: number;
    yPositionMode: number;
    lineHeight?: number;
    bodyWidth: number;
    scrollHeight: number;
    barHidden: boolean;
    layoutKey?: string;
};

/** Extend the cache's effects text and scrollbar inside the original equipment interface. */
export class EquipmentEffectsPanel {
    private readonly saved = new WeakMap<object, Saved>();

    constructor(
        private readonly manager: () => any,
        private readonly measure?: (text: string, font: number) => number | undefined,
        private readonly runScript?: (id: number, args: number[]) => void,
    ) {}

    scriptFinished(script: number, lines: string[]): void {
        if (EFFECT_SCRIPTS.has(script)) this.update(lines);
    }

    update(lines: string[]): void {
        const manager = this.manager(), body = manager?.getWidgetByUid?.(EFFECTS_BODY);
        if (!body) return;
        const text = body.children?.find((child: any) => child?.type === 4);
        if (!text) return;
        const scrollbar = manager.getWidgetByUid(EFFECTS_SCROLLBAR);
        const hasBar = scrollbar?.uid === EFFECTS_SCROLLBAR;
        manager.ensureLayout?.(text);
        let state = this.saved.get(text);
        if (!state) {
            state = {
                native: text.text ?? "", rendered: "", height: text.height ?? 0, rawHeight: text.rawHeight ?? 0,
                heightMode: text.heightMode ?? 0, lineHeight: text.lineHeight,
                y: text.y ?? 0, yPositionMode: text.yPositionMode ?? 0,
                bodyWidth: body.rawWidth || body.width || text.width || 130,
                scrollHeight: body.scrollHeight ?? body.height ?? 0,
                barHidden: !hasBar || !!(scrollbar.hidden || scrollbar.isHidden),
            };
            this.saved.set(text, state);
        }
        if (text.text !== state.rendered) state.native = text.text ?? "";
        const native = /^When wearing gear/i.test(state.native.replace(/<[^>]*>/g, "")) ? "" : state.native;
        const rendered = lines.length
            ? [native.replace(/(?:<br>)+$/i, ""), lines.join("<br>")].filter(Boolean).join("<br><br>")
            : state.native;
        const layoutKey = JSON.stringify([rendered, body.height]);
        if (text.text === rendered && state.layoutKey === layoutKey) return;
        if (!lines.length && text.text === rendered && state.layoutKey === undefined) return;

        const measureText = (line: string) => this.measure?.(line, text.fontId ?? 495) ?? line.replace(/<[^>]*>/g, "").length * 6;
        const contentHeight = (width: number) => wrapTextToWidth(rendered, Math.max(1, width), measureText).length * AFFIX_LINE_HEIGHT + 6;
        const fullWidth = state.bodyWidth + (state.barHidden ? 0 : SCROLLBAR_SPACE);
        const needsScroll = hasBar && (lines.length ? contentHeight(fullWidth) > body.height : !state.barHidden);
        const width = lines.length ? fullWidth - (needsScroll ? SCROLLBAR_SPACE : 0) : state.bodyWidth;
        const height = lines.length ? contentHeight(width) : state.rawHeight;

        state.rendered = rendered;
        state.layoutKey = layoutKey;
        text.text = rendered;
        text.rawHeight = height;
        text.height = lines.length ? height : state.height;
        text.heightMode = lines.length ? 0 : state.heightMode;
        text.y = lines.length ? text.rawY ?? 0 : state.y;
        text.yPositionMode = lines.length ? 0 : state.yPositionMode;
        text.lineHeight = lines.length ? AFFIX_LINE_HEIGHT : state.lineHeight;

        body.rawWidth = body.width = width;
        body.scrollHeight = lines.length ? Math.max(body.height ?? 0, height) : state.scrollHeight;
        body.scrollY = Math.max(0, Math.min(body.scrollY ?? 0, body.scrollHeight - (body.height ?? 0)));
        if (hasBar) {
            scrollbar.hidden = scrollbar.isHidden = !needsScroll;
            if (needsScroll) {
                if (!scrollbar.children?.length) {
                    this.runScript?.(SCROLLBAR_INIT, [EFFECTS_SCROLLBAR, EFFECTS_BODY, ...SCROLLBAR_SPRITES]);
                }
                this.runScript?.(SCROLLBAR_RESIZE, [EFFECTS_SCROLLBAR, EFFECTS_BODY, body.scrollY]);
            }
            manager.invalidateWidget?.(scrollbar, "item-affix-effects-scrollbar");
        }
        manager.invalidateWidget?.(body, "item-affix-effects");
        manager.invalidateWidgetRender?.(text, "item-affix-effects");
        manager.invalidateWidgetRender?.(body, "item-affix-effects");
    }
}
