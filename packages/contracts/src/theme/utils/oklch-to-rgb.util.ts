import { delinearizeChannel } from './delinearize-channel.util';
import { gamutMapOklch } from './gamut-map-oklch.util';
import { oklabToLinearRgb } from './oklab-to-linear-rgb.util';
import { oklchToOklab } from './oklch-to-oklab.util';
import { rgb } from './rgb.util';

import type { OklchColorInterface } from '../interface/oklch-color.interface';
import type { RgbaColorInterface } from '../interface/rgba-color.interface';

export const oklchToRgb = (color: OklchColorInterface, alpha = 1): RgbaColorInterface => {
    const mapped = gamutMapOklch({ ...color, lightness: Math.min(1, Math.max(0, color.lightness)) });
    const { red, green, blue } = oklabToLinearRgb(oklchToOklab(mapped));

    return rgb(delinearizeChannel(red), delinearizeChannel(green), delinearizeChannel(blue), alpha);
};
