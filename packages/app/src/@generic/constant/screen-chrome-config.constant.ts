import type { ScreenChromeConfigOverridesInterface } from '@rnw-community/react-native-screen-chrome';

export const SCREEN_CHROME_TITLE_CLEARANCE = 8;

export const SCREEN_CHROME_HEADER_SCROLL_ANIMATION = { opacityInputRange: [0, 24] } as const;

export const SCREEN_CHROME_CONFIG: ScreenChromeConfigOverridesInterface = {
    collapsedHeaderHeight: 32,
    topFadeHeight: 84,
    bottomFadeHeight: 96,
    headerBackdropHeight: 84,
    intensity: 40,
    maxBlurIntensity: 44
};
