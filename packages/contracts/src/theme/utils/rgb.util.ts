import type { RgbaColorInterface } from '../interface/rgba-color.interface';

export const rgb = (r: number, g: number, b: number, a = 1): RgbaColorInterface => ({ r, g, b, a });
