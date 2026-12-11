const CHANNEL_MAX = 255;
const SRGB_THRESHOLD = 0.040_45;

export const linearizeChannel = (channel: number): number => {
    const value = channel / CHANNEL_MAX;

    return value <= SRGB_THRESHOLD ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
};
