import type { RgbaColorInterface } from '../interface/rgba-color.interface';

const CHANNEL_MAX = 255;
const LINEAR_THRESHOLD = 0.039_28;
const LINEAR_DIVISOR = 12.92;
const GAMMA_OFFSET = 0.055;
const GAMMA_DIVISOR = 1.055;
const GAMMA_EXPONENT = 2.4;
const RED_WEIGHT = 0.2126;
const GREEN_WEIGHT = 0.7152;
const BLUE_WEIGHT = 0.0722;

const linearize = (channel: number): number => {
    const value = channel / CHANNEL_MAX;

    return value <= LINEAR_THRESHOLD ? value / LINEAR_DIVISOR : ((value + GAMMA_OFFSET) / GAMMA_DIVISOR) ** GAMMA_EXPONENT;
};

export const relativeLuminance = (color: RgbaColorInterface): number =>
    RED_WEIGHT * linearize(color.red) + GREEN_WEIGHT * linearize(color.green) + BLUE_WEIGHT * linearize(color.blue);
