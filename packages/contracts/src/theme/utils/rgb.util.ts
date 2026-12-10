import type { RgbaColorInterface } from '../interface/rgba-color.interface';

export const rgb = (red: number, green: number, blue: number, alpha = 1): RgbaColorInterface => ({ red, green, blue, alpha });
