import { CollapsibleHeaderBackdrop } from '@rnw-community/react-native-screen-chrome';

const SCROLL_ANIMATION = { opacityInputRange: [0, 24] } as const;

export const ScreenHeaderBackdrop = () => <CollapsibleHeaderBackdrop scrollAnimation={SCROLL_ANIMATION} />;
