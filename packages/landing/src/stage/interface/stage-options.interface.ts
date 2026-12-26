export interface StageOptionsInterface {
    readonly canvas: HTMLCanvasElement;
    readonly coins: number;
    readonly lamp: ArrayBuffer;
    readonly land: ArrayBuffer;
    readonly pictures: readonly ImageBitmap[];
    readonly signal: AbortSignal;
}
