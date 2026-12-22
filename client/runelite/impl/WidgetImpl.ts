import type { Point } from "@runelite/api/Point";
import type { Widget } from "@runelite/api/widgets/Widget";
import type { WidgetManager } from "../../widgets/WidgetManager";
import type { WidgetNode } from "../../widgets/WidgetNode";

/** The widget manager surface the wrapper reads (a test may stub it). */
export type WidgetSource = Pick<WidgetManager, "getWidgetByUid"> &
    Partial<Pick<WidgetManager,
        "getDynamicChildrenByParent" | "getStaticChildrenByParentUid" | "isEffectivelyHidden" |
        "invalidateWidgetRender" | "invalidateWidget">>;

/**
 * RuneLite's Widget over one of our WidgetNodes. Every getter reads the node live, so a wrapper
 * kept across frames stays current; `getCanvasLocation` is the renderer's last laid-out position.
 */
export class WidgetImpl implements Widget {
    constructor(
        private readonly manager: WidgetSource,
        private readonly node: WidgetNode,
    ) {}

    getId(): number {
        return this.node.uid | 0;
    }

    getText(): string {
        return this.node.text ?? "";
    }

    getSpriteId(): number {
        return this.node.spriteId ?? -1;
    }

    getItemId(): number {
        return this.node.itemId ?? -1;
    }

    getItemQuantity(): number {
        return this.node.itemQuantity ?? 0;
    }

    isSelfHidden(): boolean {
        return this.node.isHidden === true || this.node.hidden === true;
    }

    isHidden(): boolean {
        if (this.isSelfHidden()) return true;
        return this.manager.isEffectivelyHidden?.(this.node.uid | 0) === true;
    }

    getCanvasLocation(): Point | null {
        const x = this.node._absX, y = this.node._absY;
        return Number.isFinite(x) && Number.isFinite(y) ? { x: x as number, y: y as number } : null;
    }

    getWidth(): number {
        return (this.node._absWidth ?? this.node.width) | 0;
    }

    getHeight(): number {
        return (this.node._absHeight ?? this.node.height) | 0;
    }

    getRelativeX(): number {
        return this.node.x | 0;
    }

    getRelativeY(): number {
        return this.node.y | 0;
    }

    getScrollX(): number {
        return this.node.scrollX | 0;
    }

    getScrollY(): number {
        return this.node.scrollY | 0;
    }

    getScrollWidth(): number {
        return this.node.scrollWidth | 0;
    }

    getScrollHeight(): number {
        return this.node.scrollHeight | 0;
    }

    getChildren(): Widget[] {
        const children = this.manager.getStaticChildrenByParentUid?.(this.node.uid | 0) ?? (this.node.children ?? []);
        return children.filter((child): child is WidgetNode => !!child).map((child) => new WidgetImpl(this.manager, child));
    }

    getDynamicChildren(): Widget[] {
        const children = this.manager.getDynamicChildrenByParent?.(this.node) ?? [];
        return children.filter((child): child is WidgetNode => !!child).map((child) => new WidgetImpl(this.manager, child));
    }

    getParent(): Widget | null {
        const parentUid = this.node.parentUid | 0;
        if (parentUid < 0) return null;
        const parent = this.manager.getWidgetByUid(parentUid);
        return parent ? new WidgetImpl(this.manager, parent) : null;
    }

    getChild(index: number): Widget | null {
        if (!(index >= 0)) return null;
        const dynamic = this.getDynamicChildren().find((child) => child.getIndex() === index);
        if (dynamic) return dynamic;
        return this.getStaticChildren()[index] ?? null;
    }

    getStaticChildren(): Widget[] {
        return this.getChildren();
    }

    getIndex(): number {
        const childIndex = this.node.childIndex;
        if (typeof childIndex === "number" && childIndex >= 0) return childIndex | 0;
        const parent = this.getParent();
        if (!parent) return 0;
        const index = parent.getStaticChildren().findIndex((child) => child.getId() === this.getId());
        return index >= 0 ? index : 0;
    }

    getBounds(): { x: number; y: number; width: number; height: number } | null {
        const x = this.node._absX, y = this.node._absY;
        if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
        return {
            x: x as number,
            y: y as number,
            width: Math.max(0, this.getWidth()),
            height: Math.max(0, this.getHeight()),
        };
    }

    getOpacity(): number {
        return ((this.node.transparency ?? this.node.opacity ?? 0) | 0) & 0xff;
    }

    setOpacity(opacity: number): Widget {
        const value = Math.max(0, Math.min(255, opacity | 0));
        this.node.transparency = value;
        this.node.opacity = value;
        this.manager.invalidateWidgetRender?.(this.node);
        return this;
    }

    setHidden(hidden: boolean): Widget {
        if (this.node.hidden === hidden && this.node.isHidden === hidden) return this;
        this.node.hidden = hidden;
        this.node.isHidden = hidden;
        if (hidden) this.manager.invalidateWidgetRender?.(this.node);
        else this.manager.invalidateWidget?.(this.node);
        return this;
    }

    setText(text: string): Widget {
        const value = text ?? "";
        if ((this.node.text ?? "") === value) return this;
        this.node.text = value;
        this.manager.invalidateWidget?.(this.node);
        return this;
    }
}

/** The RuneLite Widget for a component id, or null when it is not loaded. */
export function getWidget(manager: WidgetSource | undefined, componentId: number): Widget | null {
    const node = manager?.getWidgetByUid(componentId | 0);
    return node ? new WidgetImpl(manager!, node) : null;
}
