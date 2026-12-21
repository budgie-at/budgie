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
    const { backgroundColor: solid } = useResolveClassNames('bg-grouped-surface/85');
    const { backgroundColor: wash } = useResolveClassNames('bg-grouped-surface/0');

    const veil = { solid: isString(solid) ? solid : 'transparent', wash: isString(wash) ? wash : 'transparent' };
    const veiledConfig = { ...config, colors: { light: veil, dark: veil } };

    return (
        <ScreenChromeProvider colorScheme={theme} config={veiledConfig} syncNativeScrollOffset={syncNativeScrollOffset}>
            {children}
        </ScreenChromeProvider>
    );
};
