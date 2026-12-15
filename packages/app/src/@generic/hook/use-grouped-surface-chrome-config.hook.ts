import { useResolveClassNames, useUniwind } from 'uniwind';

import { isDefined, isString } from '@rnw-community/shared';

import type { ScreenChromeConfigOverridesInterface } from '@rnw-community/react-native-screen-chrome';

const RGB_COLOR_PATTERN = /^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/iu;
const HEX_COLOR_PATTERN = /^#([0-9a-f]{3}|[0-9a-f]{6})$/iu;
const SHORT_HEX_LENGTH = 3;
const HEX_RADIX = 16;

const GROUPED_SURFACE_COLOR_ALPHAS = {
    light: {
        colors: { solid: 0.52, wash: 0.08 },
        fallbackColors: { solid: 0.92, wash: 0.18 }
    },
    dark: {
        colors: { solid: 0.56, wash: 0.1 },
        fallbackColors: { solid: 0.88, wash: 0.16 }
    }
} as const;

const applyColorAlpha = (color: string, alpha: number): string => {
    const trimmed = color.trim();
    const rgbMatch = RGB_COLOR_PATTERN.exec(trimmed);

    if (isDefined(rgbMatch)) {
        const [, red, green, blue] = rgbMatch;

        return `rgba(${red}, ${green}, ${blue}, ${alpha})`;
    }

    const hexMatch = HEX_COLOR_PATTERN.exec(trimmed);

    if (isDefined(hexMatch)) {
        const [, rawHex] = hexMatch;
        const hex = rawHex.length === SHORT_HEX_LENGTH ? rawHex.replaceAll(/(.)/gu, '$1$1') : rawHex;
        const red = Number.parseInt(hex.slice(0, 2), HEX_RADIX);
        const green = Number.parseInt(hex.slice(2, 4), HEX_RADIX);
        const blue = Number.parseInt(hex.slice(4, 6), HEX_RADIX);

        return `rgba(${red}, ${green}, ${blue}, ${alpha})`;
    }

    return color;
};

export const useGroupedSurfaceChromeConfig = (config: ScreenChromeConfigOverridesInterface): ScreenChromeConfigOverridesInterface => {
    const { theme } = useUniwind();
    const { backgroundColor } = useResolveClassNames('bg-grouped-surface');

    if (!isString(backgroundColor)) {
        return config;
    }

    const themeAlphas = GROUPED_SURFACE_COLOR_ALPHAS[theme];

    return {
        ...config,
        colors: {
            [theme]: {
                solid: applyColorAlpha(backgroundColor, themeAlphas.colors.solid),
                wash: applyColorAlpha(backgroundColor, themeAlphas.colors.wash)
            }
        },
        fallbackColors: {
            [theme]: {
                solid: applyColorAlpha(backgroundColor, themeAlphas.fallbackColors.solid),
                wash: applyColorAlpha(backgroundColor, themeAlphas.fallbackColors.wash)
            }
        }
    };
};
