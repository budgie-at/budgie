import { Trans } from '@lingui/react/macro';
import { Text, View } from 'react-native';

import { isPositiveNumber } from '@rnw-community/shared';

import { FOOTNOTE_MAX_FONT_SIZE_MULTIPLIER } from '../../../@generic/constant/footnote-max-font-size-multiplier.constant';
import { TITLE_MAX_FONT_SIZE_MULTIPLIER } from '../../../@generic/constant/title-max-font-size-multiplier.constant';
import { WealthSelector } from '../../selector/wealth.selector';

interface Props {
    readonly pointCount: number;
}

export const WealthChartStatus = ({ pointCount }: Props) => (
    <View className="h-[184px] w-full items-center justify-center gap-y-xs overflow-hidden px-7xl" testID={WealthSelector.ChartEmpty}>
        <Text
            className="text-secondary-foreground text-center text-[15px] font-semibold"
            numberOfLines={2}
            maxFontSizeMultiplier={TITLE_MAX_FONT_SIZE_MULTIPLIER}
        >
            {isPositiveNumber(pointCount) ? <Trans>Net worth tracked from today</Trans> : <Trans>No net worth history yet</Trans>}
        </Text>
        <Text
            className="text-secondary-foreground text-center text-[13px]"
            numberOfLines={2}
            maxFontSizeMultiplier={FOOTNOTE_MAX_FONT_SIZE_MULTIPLIER}
        >
            {isPositiveNumber(pointCount) ? (
                <Trans>The chart line starts tomorrow</Trans>
            ) : (
                <Trans>The chart fills in as you add transactions</Trans>
            )}
        </Text>
    </View>
);
