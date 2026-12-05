import { Text, View } from 'react-native';

import { isDefined, isNotEmptyString } from '@rnw-community/shared';

import { CollapsibleChromePage } from '../../../@generic/component/collapsible-chrome-page/collapsible-chrome-page';
import { GoBackButton } from '../../../@generic/component/go-back-button/go-back-button';
import { GroupedSurface } from '../../../@generic/component/grouped-surface/grouped-surface';
import { CHROME_TITLE_TEXT_PROPS } from '../../../@generic/constant/chrome-title-text-props.constant';
import { GROUPED_SURFACE_CHROME_COLORS } from '../../../@generic/constant/grouped-surface-chrome-colors.constant';
import { INTRO_MAX_FONT_SIZE_MULTIPLIER } from '../../../@generic/constant/intro-max-font-size-multiplier.constant';
import { MAX_FONT_SIZE_MULTIPLIER } from '../../../@generic/constant/max-font-size-multiplier.constant';
import { SCREEN_CHROME_CONFIG } from '../../../@generic/constant/screen-chrome-config.constant';
import { SCREEN_CHROME_CONTENT_INSET_TOP } from '../../../@generic/constant/screen-chrome-content-inset.constant';

import type { ScreenChromeConfigOverridesInterface } from '@rnw-community/react-native-screen-chrome';
import type { ReactNode, Ref } from 'react';
import type { KeyboardAwareScrollViewRef } from 'react-native-keyboard-controller';

interface Props {
    readonly title: string;
    readonly description?: string;
    readonly onGoBack: () => void;
    readonly footerButton: ReactNode;
    readonly testID?: string;
    readonly scrollRef?: Ref<KeyboardAwareScrollViewRef>;
    readonly children: ReactNode;
}

const SYNC_SETUP_CHROME_CONFIG: ScreenChromeConfigOverridesInterface = {
    ...SCREEN_CHROME_CONFIG,
    headerBackdropHeight: SCREEN_CHROME_CONTENT_INSET_TOP,
    colors: GROUPED_SURFACE_CHROME_COLORS,
    maskStops: {
        top: {
            0: { color: '#000000' },
            0.25: { color: '#000000' },
            0.5: { color: '#000000' },
            0.75: { color: '#000000' },
            0.9: { color: '#000000' },
            1: { color: 'transparent' }
        }
    }
};

export const SyncSetupPage = ({ title, description, onGoBack, footerButton, testID, scrollRef, children }: Props) => {
    const largeTitle = (
        <Text
            className="text-primary font-medium text-3xl"
            {...CHROME_TITLE_TEXT_PROPS}
            maxFontSizeMultiplier={INTRO_MAX_FONT_SIZE_MULTIPLIER}
        >
            {title}
        </Text>
    );
    const smallTitle = (
        <View className="items-center">
            <Text
                className="text-primary text-lg leading-[22px] font-semibold text-center"
                numberOfLines={1}
                maxFontSizeMultiplier={MAX_FONT_SIZE_MULTIPLIER}
            >
                {title}
            </Text>
        </View>
    );
    const footer = isDefined(footerButton) ? (
        <View className="border-t-hairline border-surface-separator bg-surface px-5xl pt-lg">
            <View className="absolute inset-x-0 top-full h-[64px] bg-surface" pointerEvents="none" />
            {footerButton}
        </View>
    ) : null;

    return (
        <GroupedSurface>
            <CollapsibleChromePage
                largeTitle={largeTitle}
                smallTitle={smallTitle}
                leading={<GoBackButton onPress={onGoBack} />}
                contentClassName="gap-y-3xl"
                footer={footer}
                testID={testID}
                chromeConfig={SYNC_SETUP_CHROME_CONFIG}
                {...(isDefined(scrollRef) && { scrollViewProps: { ref: scrollRef } })}
            >
                {isNotEmptyString(description) ? (
                    <Text
                        maxFontSizeMultiplier={INTRO_MAX_FONT_SIZE_MULTIPLIER}
                        className="text-secondary-foreground px-3xl text-[15px] leading-[20px]"
                    >
                        {description}
                    </Text>
                ) : null}
                {children}
            </CollapsibleChromePage>
        </GroupedSurface>
    );
};
