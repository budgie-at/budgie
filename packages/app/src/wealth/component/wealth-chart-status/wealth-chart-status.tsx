import { Trans } from '@lingui/react/macro';
import { Text, View } from 'react-native';

import { isPositiveNumber } from '@rnw-community/shared';

import { WealthSelector } from '../../selector/wealth.selector';

interface Props {
    readonly pointCount: number;
}

export const WealthChartStatus = ({ pointCount }: Props) => (
    <View className="h-[184px] w-full items-center justify-center gap-y-xs px-7xl" testID={WealthSelector.ChartEmpty}>
        {isPositiveNumber(pointCount) ? (
            <>
                <Text className="text-secondary-foreground text-center text-[15px] font-semibold">
                    <Trans>Net worth tracked from today</Trans>
                </Text>
                <Text className="text-secondary-foreground text-center text-[13px]">
                    <Trans>The chart line starts tomorrow</Trans>
                </Text>
            </>
        ) : (
            <>
                <Text className="text-secondary-foreground text-center text-[15px] font-semibold">
                    <Trans>No net worth history yet</Trans>
                </Text>
                <Text className="text-secondary-foreground text-center text-[13px]">
                    <Trans>The chart fills in as you add transactions</Trans>
                </Text>
            </>
        )}
    </View>
);
