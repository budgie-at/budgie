import { Text, View } from 'react-native';

import { isDefined, isNotEmptyString } from '@rnw-community/shared';

import { FixedChromePage } from '../../../@generic/component/fixed-chrome-page/fixed-chrome-page';
import { GoBackButton } from '../../../@generic/component/go-back-button/go-back-button';
import { GroupedSurface } from '../../../@generic/component/grouped-surface/grouped-surface';
import { INTRO_MAX_FONT_SIZE_MULTIPLIER } from '../../../@generic/constant/intro-max-font-size-multiplier.constant';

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

export const SyncSetupPage = ({ title, description, onGoBack, footerButton, testID, scrollRef, children }: Props) => {
    const footer = isDefined(footerButton) ? (
        <View className="border-t-hairline border-surface-separator bg-surface px-5xl pt-lg">
            <View className="absolute inset-x-0 top-full h-[64px] bg-surface" pointerEvents="none" />
            {footerButton}
        </View>
    ) : null;

    return (
        <GroupedSurface>
            <FixedChromePage
                title={title}
                leading={<GoBackButton onPress={onGoBack} />}
                footer={footer}
                testID={testID}
                scrollRef={scrollRef}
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
            </FixedChromePage>
        </GroupedSurface>
    );
};
