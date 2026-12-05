import { Text, View } from 'react-native';

import { GroupedListRow } from '../../../@generic/component/grouped-list-row/grouped-list-row';
import { INTRO_MAX_FONT_SIZE_MULTIPLIER } from '../../../@generic/constant/intro-max-font-size-multiplier.constant';

import type { ReactNode } from 'react';

interface Props {
    readonly number: number;
    readonly children: ReactNode;
    readonly detail?: string;
    readonly onPress?: () => void;
}

export const SyncGuideStep = ({ number, children, detail, onPress }: Props) => (
    <GroupedListRow
        left={
            <View className="min-h-[36px] min-w-[36px] items-center justify-center self-start rounded-full bg-surface-disc px-xs">
                <Text
                    maxFontSizeMultiplier={INTRO_MAX_FONT_SIZE_MULTIPLIER}
                    className="text-[15px] leading-[21px] font-semibold text-primary"
                >
                    {number}
                </Text>
            </View>
        }
        title={
            <Text maxFontSizeMultiplier={INTRO_MAX_FONT_SIZE_MULTIPLIER} className="text-[15px] leading-[21px] text-primary">
                {children}
            </Text>
        }
        subtitle={detail}
        onPress={onPress}
    />
);
