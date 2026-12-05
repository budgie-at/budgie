import { Text, View } from 'react-native';

import { isDefined, isNotEmptyString } from '@rnw-community/shared';

import { CollapsibleChromePage } from '../../../@generic/component/collapsible-chrome-page/collapsible-chrome-page';
import { GoBackButton } from '../../../@generic/component/go-back-button/go-back-button';
import { GroupedSurface } from '../../../@generic/component/grouped-surface/grouped-surface';
import { GROUPED_SURFACE_CHROME_COLORS } from '../../../@generic/constant/grouped-surface-chrome-colors.constant';
import { INTRO_MAX_FONT_SIZE_MULTIPLIER } from '../../../@generic/constant/intro-max-font-size-multiplier.constant';
import { SCREEN_CHROME_CONFIG } from '../../../@generic/constant/screen-chrome-config.constant';

import type { ScreenChromeConfigOverridesInterface } from '@rnw-community/react-native-screen-chrome';
import type { ReactNode } from 'react';

interface Props {
    readonly title: string;
    readonly description?: string;
    readonly onGoBack: () => void;
    readonly footerButton: ReactNode;
    readonly testID?: string;
    readonly children: ReactNode;
}

const SYNC_SETUP_CHROME_CONFIG: ScreenChromeConfigOverridesInterface = {
    ...SCREEN_CHROME_CONFIG,
    headerBackdropHeight: 140,
    colors: GROUPED_SURFACE_CHROME_COLORS,
    maskStops: {
        top: {
            0: { color: '#000000' },
            0.25: { color: '#000000' },
            0.5: { color: '#000000' },
            0.75: { color: '#000000' },
            0.88: { color: 'rgba(0,0,0,0.5)' },
            1: { color: 'transparent' }
        }
    }
};

export const SyncSetupPage = ({ title, description, onGoBack, footerButton, testID, children }: Props) => {
    const footer = isDefined(footerButton) ? (
        <View className="border-t-hairline border-surface-separator bg-surface px-5xl pt-lg">
            <View className="absolute inset-x-0 top-full h-[64px] bg-surface" pointerEvents="none" />
            {footerButton}
        </View>
    ) : null;

    return (
        <GroupedSurface>
            <CollapsibleChromePage
                title={title}
                leading={<GoBackButton onPress={onGoBack} />}
                contentClassName="gap-y-3xl"
                footer={footer}
                testID={testID}
                chromeConfig={SYNC_SETUP_CHROME_CONFIG}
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
