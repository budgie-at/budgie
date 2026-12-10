import type { RgbaColorInterface } from '../interface/rgba-color.interface';

export const mixColors = (source: RgbaColorInterface, target: RgbaColorInterface, amount: number): RgbaColorInterface => ({
    r: source.r + (target.r - source.r) * amount,
    g: source.g + (target.g - source.g) * amount,
    b: source.b + (target.b - source.b) * amount,
    a: source.a + (target.a - source.a) * amount
});
