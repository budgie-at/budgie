export interface StoryControlsInterface {
    readonly pause: (isPaused: boolean) => void;
    readonly rub: () => void;
    readonly sleep: () => void;
}
