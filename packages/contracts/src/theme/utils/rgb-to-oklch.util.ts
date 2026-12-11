import { rgbToOklab } from './rgb-to-oklab.util';

import type { OklchColorInterface } from '../interface/oklch-color.interface';
import type { RgbaColorInterface } from '../interface/rgba-color.interface';

const ACHROMATIC_EPSILON = 1e-4;
const HALF_TURN_DEGREES = 180;
const FULL_TURN_DEGREES = 360;

export const rgbToOklch = (color: RgbaColorInterface): OklchColorInterface => {
    const { lightness, axisA, axisB } = rgbToOklab(color);
    const chroma = Math.hypot(axisA, axisB);
    const hue = chroma < ACHROMATIC_EPSILON ? 0 : (Math.atan2(axisB, axisA) * HALF_TURN_DEGREES) / Math.PI;

    return { lightness, chroma, hue: (hue + FULL_TURN_DEGREES) % FULL_TURN_DEGREES };
};
