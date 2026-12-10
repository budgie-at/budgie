import { THEME_ROOT_FONT_SIZE_PX } from '../constant/theme-root-font-size.constant';

import { clampThemeScales } from './clamp-theme-scales.util';

import type { ThemeScaleGroupInterface } from '../interface/theme-scale-group.interface';
import type { ThemeScalesInterface } from '../interface/theme-scales.interface';

const STROKE_25_PX = 2.1875;

const SPACING_PX = {
    xxs: 2,
    xs: 4,
    sm: 6,
    md: 8,
    lg: 10,
    xl: 12,
    '2xl': 14,
    '3xl': 16,
    '4xl': 18,
    '5xl': 20,
    '6xl': 22,
    '7xl': 24,
    '8xl': 28
};

const TEXT_PX = {
    xxxs: 8,
    xxs: 11,
    xs: 12,
    sm: 14,
    md: 16,
    lg: 18,
    xl: 20,
    '2xl': 22,
    '3xl': 24,
    '4xl': 28,
    '4_5xl': 30,
    '5xl': 32,
    '6xl': 36,
    '7xl': 48,
    '8xl': 60
};

const RADIUS_PX = { xxs: 2, xs: 4, sm: 6, md: 8, lg: 10, xl: 12, '2xl': 14, '3xl': 16, '4xl': 18, '5xl': 20, '6xl': 22, '7xl': 24 };

const spacingMultiplier = (scales: ThemeScalesInterface): number => scales.spacing;

const SCALE_GROUPS: readonly ThemeScaleGroupInterface[] = [
    { namespace: 'padding', steps: SPACING_PX, multiplier: spacingMultiplier },
    { namespace: 'margin', steps: SPACING_PX, multiplier: spacingMultiplier },
    { namespace: 'gap', steps: SPACING_PX, multiplier: spacingMultiplier },
    { namespace: 'text', steps: TEXT_PX, multiplier: scales => scales.text },
    { namespace: 'radius', steps: RADIUS_PX, multiplier: scales => scales.radius }
];

const toRem = (px: number): string => `${Number((px / THEME_ROOT_FONT_SIZE_PX).toFixed(3))}rem`;

export const resolveThemeScales = (scales: ThemeScalesInterface): Record<string, string> => {
    const clamped = clampThemeScales(scales);

    const entries: [string, string][] = [
        ...SCALE_GROUPS.flatMap(group =>
            Object.entries(group.steps).map(([step, px]): [string, string] => {
                const name = `${group.namespace}-${step}`;

                return [`--${name}`, toRem(clamped.overrides[name] ?? px * group.multiplier(clamped))];
            })
        ),
        ['--stroke-25', toRem(STROKE_25_PX)]
    ];

    return Object.fromEntries(entries);
};
