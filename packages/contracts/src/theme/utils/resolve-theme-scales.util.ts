const ROOT_FONT_SIZE_PX = 14;
const STROKE_25_PX = 2.1875;
const REM_DECIMALS = 3;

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

const toRem = (px: number): string => `${Number((px / ROOT_FONT_SIZE_PX).toFixed(REM_DECIMALS))}rem`;

const scaleVariables = (namespace: string, scale: Readonly<Record<string, number>>): [string, string][] =>
    Object.entries(scale).map(([step, px]) => [`--${namespace}-${step}`, toRem(px)]);

export const resolveThemeScales = (): Record<string, string> =>
    Object.fromEntries([
        ...scaleVariables('padding', SPACING_PX),
        ...scaleVariables('margin', SPACING_PX),
        ...scaleVariables('gap', SPACING_PX),
        ...scaleVariables('text', TEXT_PX),
        ...scaleVariables('radius', RADIUS_PX),
        ['--stroke-25', toRem(STROKE_25_PX)]
    ]);
