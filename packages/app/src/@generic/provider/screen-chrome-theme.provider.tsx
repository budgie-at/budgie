import { Platform } from 'react-native';
import { useResolveClassNames, useUniwind } from 'uniwind';

import { ScreenChromeProvider } from '@rnw-community/react-native-screen-chrome';
import { isString } from '@rnw-community/shared';

import { SettledEdgeFadeBand } from '../component/settled-edge-fade-band/settled-edge-fade-band';
import { SCREEN_CHROME_CONFIG } from '../constant/screen-chrome-config.constant';

import type { EdgeFadeBandRenderer, ScreenChromeConfigOverridesInterface } from '@rnw-community/react-native-screen-chrome';
import type { ReactNode } from 'react';

interface Props {
    readonly children: ReactNode;
    readonly syncNativeScrollOffset?: boolean;
    readonly config?: ScreenChromeConfigOverridesInterface;
}

const renderSettledEdgeFadeBand: EdgeFadeBandRenderer = ({ defaultBand }) => <SettledEdgeFadeBand>{defaultBand}</SettledEdgeFadeBand>;
const EDGE_FADE_BAND_PROPS = Platform.OS === 'android' ? { renderEdgeFadeBand: renderSettledEdgeFadeBand } : {};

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
        <ScreenChromeProvider
            colorScheme={theme}
            config={veiledConfig}
            syncNativeScrollOffset={syncNativeScrollOffset}
            {...EDGE_FADE_BAND_PROPS}
        >
            {children}
        </ScreenChromeProvider>
    );
};
