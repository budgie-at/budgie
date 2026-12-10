import { useResolveClassNames, useUniwind } from 'uniwind';

import { ScreenChromeProvider } from '@rnw-community/react-native-screen-chrome';
import { isString } from '@rnw-community/shared';

import { SCREEN_CHROME_CONFIG } from '../constant/screen-chrome-config.constant';
import { SCREEN_CHROME_SURFACE_CLASSES } from '../constant/screen-chrome-surface-classes.constant';

import type { ScreenChromeConfigOverridesInterface } from '@rnw-community/react-native-screen-chrome';
import type { ReactNode } from 'react';

interface Props {
    readonly children: ReactNode;
    readonly syncNativeScrollOffset?: boolean;
    readonly config?: ScreenChromeConfigOverridesInterface;
}

export const ScreenChromeThemeProvider = ({ children, syncNativeScrollOffset, config = SCREEN_CHROME_CONFIG }: Props) => {
    const { theme } = useUniwind();
    const { backgroundColor: solid } = useResolveClassNames(SCREEN_CHROME_SURFACE_CLASSES[theme].solid);
    const { backgroundColor: wash } = useResolveClassNames(SCREEN_CHROME_SURFACE_CLASSES[theme].wash);
    const resolvedConfig =
        isString(solid) && isString(wash) ? { colors: { light: { solid, wash }, dark: { solid, wash } }, ...config } : config;

    return (
        <ScreenChromeProvider colorScheme={theme} config={resolvedConfig} syncNativeScrollOffset={syncNativeScrollOffset}>
            {children}
        </ScreenChromeProvider>
    );
};
