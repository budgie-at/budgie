import type { RgbaColorInterface } from '../interface/rgba-color.interface';

const linearize = (channel: number): number => {
    const value = channel / 255;

    return value <= 0.039_28 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
};

export const relativeLuminance = (color: RgbaColorInterface): number =>
    0.2126 * linearize(color.red) + 0.7152 * linearize(color.green) + 0.0722 * linearize(color.blue);
