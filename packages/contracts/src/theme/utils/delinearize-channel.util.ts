const CHANNEL_MAX = 255;
const LINEAR_THRESHOLD = 0.003_130_8;

export const delinearizeChannel = (linear: number): number => {
    const value = Math.max(0, linear);
    const encoded = value <= LINEAR_THRESHOLD ? 12.92 * value : 1.055 * value ** (1 / 2.4) - 0.055;

    return Math.min(CHANNEL_MAX, CHANNEL_MAX * encoded);
};
