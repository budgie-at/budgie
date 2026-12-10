import type { RgbaColorInterface } from '../interface/rgba-color.interface';

export const mixColors = (source: RgbaColorInterface, target: RgbaColorInterface, amount: number): RgbaColorInterface => ({
    red: source.red + (target.red - source.red) * amount,
    green: source.green + (target.green - source.green) * amount,
    blue: source.blue + (target.blue - source.blue) * amount,
    alpha: source.alpha + (target.alpha - source.alpha) * amount
});
