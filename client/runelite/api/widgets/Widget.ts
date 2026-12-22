import type { Point } from "../Point";

/** An interface component as ported plugins read it (RuneLite's net.runelite.api.widgets.Widget). */
export interface Widget {
    /** The component id, `(group << 16) | child`. */
    getId(): number;
    getText(): string;
    getSpriteId(): number;
    getItemId(): number;
    getItemQuantity(): number;
    /** Hidden by its own flag; RuneLite's isHidden also checks the parents, which `isSelfHidden` does not. */
    isHidden(): boolean;
    isSelfHidden(): boolean;
    /** Top left on the canvas in pixels, or null before the widget has been laid out. */
    getCanvasLocation(): Point | null;
    getWidth(): number;
    getHeight(): number;
    getRelativeX(): number;
    getRelativeY(): number;
    getScrollX(): number;
    getScrollY(): number;
    getScrollWidth(): number;
    getScrollHeight(): number;
    /** The cache-defined (static) children. */
    getChildren(): Widget[];
    /** The script-created (dynamic) children, in slot order. */
    getDynamicChildren(): Widget[];
    getParent(): Widget | null;
    /** The dynamic child in slot `index`, else the static child at array position `index`. */
    getChild(index: number): Widget | null;
    /** The static (cache-defined) children, as an array. */
    getStaticChildren(): Widget[];
    /** The index of this widget in its parent's children array. */
    getIndex(): number;
    /** The widget bounds on the canvas in device pixels, or null before layout. */
    getBounds(): { x: number; y: number; width: number; height: number } | null;
    /** Widget transparency: 0 is opaque and 255 is fully transparent (RuneLite setOpacity semantics). */
    getOpacity(): number;
    setOpacity(opacity: number): Widget;
    setHidden(hidden: boolean): Widget;
    setText(text: string): Widget;
}
