import { relativeLuminance } from './relative-luminance.util';

import type { RgbaColorInterface } from '../interface/rgba-color.interface';

export const contrastRatio = (first: RgbaColorInterface, second: RgbaColorInterface): number => {
    const firstLuminance = relativeLuminance(first);
    const secondLuminance = relativeLuminance(second);

    return (Math.max(firstLuminance, secondLuminance) + 0.05) / (Math.min(firstLuminance, secondLuminance) + 0.05);
};
