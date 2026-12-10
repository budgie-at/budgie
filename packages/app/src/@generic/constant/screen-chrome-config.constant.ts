import { Platform } from 'react-native';

import type { ScreenChromeConfigOverridesInterface } from '@rnw-community/react-native-screen-chrome';

export const SCREEN_CHROME_TITLE_CLEARANCE = 8;

const IS_ANDROID = Platform.OS === 'android';

export const SCREEN_CHROME_CONFIG: ScreenChromeConfigOverridesInterface = {
    collapsedHeaderHeight: 32,
    topFadeHeight: 118,
    bottomFadeHeight: 138,
    headerBackdropHeight: 118,
    intensity: 23,
    maxBlurIntensity: 23,
    ...(IS_ANDROID && {
        maskStops: {
            top: {
                0: { color: '#000000' },
                0.25: { color: '#000000' },
                0.5: { color: 'rgba(0,0,0,0.85)' },
                0.75: { color: 'rgba(0,0,0,0.35)' },
                1: { color: 'transparent' }
            },
            bottom: {
                0: { color: 'transparent' },
                0.25: { color: 'rgba(0,0,0,0.35)' },
                0.5: { color: 'rgba(0,0,0,0.85)' },
                0.75: { color: '#000000' },
                1: { color: '#000000' }
            }
        }
    })
};
