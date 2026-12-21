import type { ScreenChromeConfigOverridesInterface } from '@rnw-community/react-native-screen-chrome';

export const SCREEN_CHROME_TITLE_CLEARANCE = 8;

export const SCREEN_CHROME_HEADER_SCROLL_ANIMATION = { opacityInputRange: [0, 24] } as const;

export const SCREEN_CHROME_CONFIG: ScreenChromeConfigOverridesInterface = {
    collapsedHeaderHeight: 32,
    topFadeHeight: 84,
    bottomFadeHeight: 96,
    headerBackdropHeight: 84,
    intensity: 22,
    maxBlurIntensity: 22,
    maskStops: {
        top: {
            0.125: { color: '#000000' },
            0.25: { color: '#000000' },
            0.375: { color: 'rgba(0,0,0,0.93)' },
            0.5: { color: 'rgba(0,0,0,0.75)' },
            0.625: { color: 'rgba(0,0,0,0.5)' },
            0.75: { color: 'rgba(0,0,0,0.25)' },
            0.875: { color: 'rgba(0,0,0,0.07)' }
        }
    }
};
