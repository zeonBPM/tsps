export function positionTooltip(
    pointerX: number,
    pointerY: number,
    canvasWidth: number,
    canvasHeight: number,
    tooltipWidth: number,
    tooltipHeight: number,
    interactionBounds: { x: number; y: number; w: number; h: number },
    scale: number | { x: number; y: number } = 1,
): { x: number; y: number } {
    const scaleX = typeof scale === "number" ? scale : scale.x;
    const scaleY = typeof scale === "number" ? scale : scale.y;
    const gapX = 8 * scaleX, gapY = 8 * scaleY;
    const bounds = { x: 2 * scaleX, y: 2 * scaleY, right: canvasWidth - 2 * scaleX, bottom: canvasHeight - 2 * scaleY };
    const clampX = (x: number) => Math.max(bounds.x, Math.min(bounds.right - tooltipWidth, x));
    const clampY = (y: number) => Math.max(bounds.y, Math.min(bounds.bottom - tooltipHeight, y));
    const overlapsInteraction = (x: number, y: number) =>
        x < interactionBounds.x + interactionBounds.w && x + tooltipWidth > interactionBounds.x &&
        y < interactionBounds.y + interactionBounds.h && y + tooltipHeight > interactionBounds.y;

    const preferredX = clampX(pointerX - tooltipWidth / 2);
    const candidates = [
        { x: preferredX, y: interactionBounds.y + interactionBounds.h + gapY },
        { x: preferredX, y: interactionBounds.y - tooltipHeight - gapY },
        { x: interactionBounds.x + interactionBounds.w + gapX, y: pointerY - tooltipHeight / 2 },
        { x: interactionBounds.x - tooltipWidth - gapX, y: pointerY - tooltipHeight / 2 },
    ];
    for (const candidate of candidates) {
        const x = clampX(candidate.x);
        const y = clampY(candidate.y);
        if (!overlapsInteraction(x, y)) return { x, y };
    }

    // If the viewport is too small to keep clear space, choose the candidate with
    // the least overlap rather than making the item tooltip disappear.
    const fallback = [
        { x: preferredX, y: interactionBounds.y + interactionBounds.h + gapY },
        { x: preferredX, y: interactionBounds.y - tooltipHeight - gapY },
        { x: interactionBounds.x + interactionBounds.w + gapX, y: pointerY - tooltipHeight / 2 },
        { x: interactionBounds.x - tooltipWidth - gapX, y: pointerY - tooltipHeight / 2 },
    ].map(({ x, y }) => ({ x: clampX(x), y: clampY(y) }));
    const overlapArea = ({ x, y }: { x: number; y: number }) => {
        const overlapW = Math.max(0, Math.min(x + tooltipWidth, interactionBounds.x + interactionBounds.w) -
            Math.max(x, interactionBounds.x));
        const overlapH = Math.max(0, Math.min(y + tooltipHeight, interactionBounds.y + interactionBounds.h) -
            Math.max(y, interactionBounds.y));
        return overlapW * overlapH;
    };
    return fallback.reduce((best, candidate) => overlapArea(candidate) < overlapArea(best) ? candidate : best);
}
