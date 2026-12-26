import { Text, View } from 'react-native';

import { isNotEmptyString } from '@rnw-community/shared';

import { GroupedListRow } from '../../../@generic/component/grouped-list-row/grouped-list-row';
import { GROUPED_LIST_SUBTITLE_CLASSNAME } from '../../../@generic/constant/grouped-list-subtitle-class-name.constant';
import { useIsAccessibilityTextSize } from '../../../@generic/hook/use-is-accessibility-text-size.hook';
import { cn } from '../../../@generic/utils/cn.util';
import { YIELD_BREAKDOWN_ROW_MIN_HEIGHT } from '../../constant/yield-breakdown-row-min-height.constant';

interface Props {
    readonly title: string;
    readonly value: string;
    readonly subtitle?: string;
    readonly testID: string;
    readonly valueClassName?: string;
}

const ROW_STYLE = { style: { minHeight: YIELD_BREAKDOWN_ROW_MIN_HEIGHT } };
const VALUE_CLASSNAME = 'text-[17px] font-semibold tabular-nums text-primary';
const MAX_FONT_SIZE_MULTIPLIER = 2;

export const YieldBreakdownRow = ({ title, value, subtitle, testID, valueClassName = VALUE_CLASSNAME }: Props) => {
    const isAccessibilityText = useIsAccessibilityTextSize();

    const amount = (
        <Text className={valueClassName} maxFontSizeMultiplier={MAX_FONT_SIZE_MULTIPLIER}>
            {value}
        </Text>
    );

    if (isAccessibilityText) {
        const stacked = (
            <View className="gap-y-xxs">
                {amount}
                {isNotEmptyString(subtitle) ? (
                    <Text
                        className={cn('text-secondary-foreground', GROUPED_LIST_SUBTITLE_CLASSNAME)}
                        maxFontSizeMultiplier={MAX_FONT_SIZE_MULTIPLIER}
                    >
                        {subtitle.replace(' · ', '\n')}
                    </Text>
                ) : null}
            </View>
        );

        return <GroupedListRow title={title} subtitle={stacked} testID={testID} pressableProps={ROW_STYLE} />;
    }

    return <GroupedListRow title={title} subtitle={subtitle} testID={testID} pressableProps={ROW_STYLE} right={amount} />;
};
