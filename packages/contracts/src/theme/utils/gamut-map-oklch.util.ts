import { oklabToLinearRgb } from './oklab-to-linear-rgb.util';
import { oklchToOklab } from './oklch-to-oklab.util';

import type { LinearRgbInterface } from '../interface/linear-rgb.interface';
import type { OklchColorInterface } from '../interface/oklch-color.interface';

const GAMUT_TOLERANCE = 1e-4;
const SEARCH_ITERATIONS = 24;

const isInGamut = ({ red, green, blue }: LinearRgbInterface): boolean =>
    [red, green, blue].every(channel => channel >= -GAMUT_TOLERANCE && channel <= 1 + GAMUT_TOLERANCE);

export const gamutMapOklch = (color: OklchColorInterface): OklchColorInterface => {
    const fits = (chroma: number): boolean => isInGamut(oklabToLinearRgb(oklchToOklab({ ...color, chroma })));

    if (fits(color.chroma)) {
        return color;
    }

    const { low } = Array.from({ length: SEARCH_ITERATIONS }).reduce<{ low: number; high: number }>(
        ({ low: currentLow, high: currentHigh }) => {
            const middle = (currentLow + currentHigh) / 2;

            return fits(middle) ? { low: middle, high: currentHigh } : { low: currentLow, high: middle };
        },
        { low: 0, high: color.chroma }
    );

    return { ...color, chroma: low };
};
