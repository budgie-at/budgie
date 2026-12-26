import type { StageInterface } from './stage.interface';

export interface StorySessionInterface {
    readonly canvas: HTMLCanvasElement;
    readonly isPaused: () => boolean;
    readonly pixelRatio: number;
    readonly signal: AbortSignal;
    readonly stage: StageInterface;
    readonly story: HTMLElement;
}
