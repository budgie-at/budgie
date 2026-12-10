export const snapSliderValue = (ratio: number, minimum: number, maximum: number, step: number): number => {
    'worklet';
    const clampedRatio = Math.min(1, Math.max(0, ratio));
    const steps = Math.round((clampedRatio * (maximum - minimum)) / step);

    return Number((minimum + steps * step).toFixed(2));
};
