import { useResolveClassNames } from 'uniwind';

import { isString } from '@rnw-community/shared';

import type { ScreenChromeConfigOverridesInterface } from '@rnw-community/react-native-screen-chrome';

export const useGroupedSurfaceChromeConfig = (config: ScreenChromeConfigOverridesInterface): ScreenChromeConfigOverridesInterface => {
    const { backgroundColor } = useResolveClassNames('bg-grouped-surface');

    if (!isString(backgroundColor)) {
        return config;
    }

    const surfaceColors = { solid: backgroundColor, wash: backgroundColor };

    return { ...config, colors: { light: surfaceColors, dark: surfaceColors } };
};
