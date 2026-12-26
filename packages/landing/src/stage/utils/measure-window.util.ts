export const measureWindow = (canvas: HTMLCanvasElement): number =>
    Math.max(canvas.clientHeight + 2 * Number.parseFloat(getComputedStyle(canvas).top), 1);
