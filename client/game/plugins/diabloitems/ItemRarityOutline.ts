import type { ItemSpriteDrawContext } from "../../../widgets/gl/widgetsGl/glRenderOpts";
import { tagSpriteRgba } from "../inventorytags/inventoryTags";

const OUTLINE_ALPHA = Math.round(255 * 0.65);

/** One device-pixel, four-neighbour outline around the actual item image. */
export class ItemRarityOutline {
    private renderer?: ItemSpriteDrawContext["renderer"];
    private readonly keys = new Set<string>();
    private readonly sources = new WeakMap<HTMLCanvasElement, number>();
    private nextSource = 0;

    clear(): void {
        for (const key of this.keys) this.renderer?.deleteTexture(key);
        this.keys.clear();
    }

    draw(context: ItemSpriteDrawContext, color: number): void {
        const { renderer, x, y, w, h } = context;
        if (this.renderer !== renderer) {
            this.clear();
            this.renderer = renderer;
        }
        if (w < 1 || h < 1 || typeof document === "undefined") return;
        const source = context.image();
        if (!source) return;
        let id = this.sources.get(source);
        if (id === undefined) {
            id = ++this.nextSource;
            this.sources.set(source, id);
        }
        const key = `diablo-items:outline:${id}:${w}:${h}:${color}`;
        let texture = renderer.getTexture(key);
        if (!texture) {
            const rgba = source.getContext("2d")?.getImageData(0, 0, source.width, source.height).data;
            if (!rgba) return;
            const width = w + 2, height = h + 2;
            const pixels = new Int32Array(width * height);
            // Match the item sprite's nearest-neighbour sampling, with padding for edge pixels.
            for (let py = 0; py < h; py++) {
                for (let px = 0; px < w; px++) {
                    const sx = Math.min(source.width - 1, Math.floor((px + 0.5) * source.width / w));
                    const sy = Math.min(source.height - 1, Math.floor((py + 0.5) * source.height / h));
                    if (rgba[(sy * source.width + sx) * 4 + 3]) pixels[(py + 1) * width + px + 1] = 1;
                }
            }
            const canvas = document.createElement("canvas");
            canvas.width = width;
            canvas.height = height;
            const ctx = canvas.getContext("2d");
            if (!ctx) return;
            const image = ctx.createImageData(width, height);
            image.data.set(tagSpriteRgba(pixels, width, height, "outline", color, OUTLINE_ALPHA));
            ctx.putImageData(image, 0, 0);
            if (this.keys.size >= 256) this.clear();
            this.keys.add(key);
            texture = renderer.createTextureFromCanvas(key, canvas);
        }
        renderer.drawTexture(texture, x - 1, y - 1, w + 2, h + 2);
    }
}
