import { useResolveClassNames, useUniwind } from 'uniwind';

import { ScreenChromeProvider } from '@rnw-community/react-native-screen-chrome';
import { isString } from '@rnw-community/shared';

import { SCREEN_CHROME_CONFIG } from '../constant/screen-chrome-config.constant';

import type { ScreenChromeConfigOverridesInterface } from '@rnw-community/react-native-screen-chrome';
import type { ReactNode } from 'react';

interface Props {
    readonly children: ReactNode;
    readonly syncNativeScrollOffset?: boolean;
    readonly config?: ScreenChromeConfigOverridesInterface;
}

export const ScreenChromeThemeProvider = ({ children, syncNativeScrollOffset, config = SCREEN_CHROME_CONFIG }: Props) => {
    const { theme } = useUniwind();
    const { backgroundColor } = useResolveClassNames('bg-grouped-surface/85');
    const { backgroundColor: fallbackBackgroundColor } = useResolveClassNames('bg-grouped-surface/92');

    const veilColor = isString(backgroundColor) ? backgroundColor : 'transparent';
    const fallbackVeilColor = isString(fallbackBackgroundColor) ? fallbackBackgroundColor : 'transparent';
    const veil = { solid: veilColor, wash: veilColor };
    const fallbackVeil = { solid: fallbackVeilColor, wash: fallbackVeilColor };
    const veiledConfig = { ...config, colors: { light: veil, dark: veil }, fallbackColors: { light: fallbackVeil, dark: fallbackVeil } };

    return (
        <ScreenChromeProvider colorScheme={theme} config={veiledConfig} syncNativeScrollOffset={syncNativeScrollOffset}>
            {children}
        </ScreenChromeProvider>
    );
};
