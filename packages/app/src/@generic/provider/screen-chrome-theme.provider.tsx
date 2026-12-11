import { Platform } from 'react-native';
import { useResolveClassNames, useUniwind } from 'uniwind';

import { ScreenChromeProvider } from '@rnw-community/react-native-screen-chrome';
import { isString } from '@rnw-community/shared';

import { ColorSchemaEnum } from '../../theme/enum/color-schema.enum';
import { SCREEN_CHROME_CONFIG } from '../constant/screen-chrome-config.constant';

import type { ScreenChromeConfigOverridesInterface } from '@rnw-community/react-native-screen-chrome';
import type { ReactNode } from 'react';

const SCREEN_CHROME_SURFACE_CLASSES =
    Platform.OS === 'android'
        ? {
              [ColorSchemaEnum.Light]: { solid: 'bg-surface/94', wash: 'bg-surface/94' },
              [ColorSchemaEnum.Dark]: { solid: 'bg-surface/92', wash: 'bg-surface/92' }
          }
        : {
              [ColorSchemaEnum.Light]: { solid: 'bg-surface/45', wash: 'bg-surface/5' },
              [ColorSchemaEnum.Dark]: { solid: 'bg-surface/30', wash: 'bg-surface/5' }
          };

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
