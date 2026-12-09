import { UserIconNameEnum } from '@budgie/contracts';
import { useLingui } from '@lingui/react/macro';
import { router } from 'expo-router';
import { Text, View } from 'react-native';

import { isNotEmptyString } from '@rnw-community/shared';

import { Button } from '../../../@generic/component/button/button';
import { FOOTNOTE_MAX_FONT_SIZE_MULTIPLIER } from '../../../@generic/constant/footnote-max-font-size-multiplier.constant';
import { ROW_MAX_FONT_SIZE_MULTIPLIER } from '../../../@generic/constant/row-max-font-size-multiplier.constant';
import { TITLE_MAX_FONT_SIZE_MULTIPLIER } from '../../../@generic/constant/title-max-font-size-multiplier.constant';
import { CurrencyMarketChartTimeline } from '../../../market-data/component/currency-market-chart-timeline/currency-market-chart-timeline';
import { MARKET_CHART_HEIGHTS } from '../../../market-data/constant/market-chart-heights.constant';
import { MARKET_CHART_TIMELINE_HEIGHT } from '../../../market-data/constant/market-chart-timeline-height.constant';
import { MarketChartValueKindEnum } from '../../../market-data/enum/market-chart-value-kind.enum';
import { WealthHistoryStatusEnum } from '../../enum/wealth-history-status.enum';
import { WealthSelector } from '../../selector/wealth.selector';

interface Props {
    readonly historyStatus: WealthHistoryStatusEnum;
}

const STATUS_STYLE = { height: MARKET_CHART_HEIGHTS[MarketChartValueKindEnum.NET_WORTH] - MARKET_CHART_TIMELINE_HEIGHT };

export const WealthChartStatus = ({ historyStatus }: Props) => {
    const { t } = useLingui();

    const copy = {
        [WealthHistoryStatusEnum.NONE]: {
            title: t`No net worth history yet`,
            subtitle: t`The chart fills in as you add accounts`
        },
        [WealthHistoryStatusEnum.STARTS_TODAY]: {
            title: t`Net worth tracked from today`,
            subtitle: t`The chart line starts tomorrow`
        },
        [WealthHistoryStatusEnum.AVAILABLE]: {
            title: t`This range starts today`,
            subtitle: t`Choose a longer range to see your history`
        },
        [WealthHistoryStatusEnum.UNAVAILABLE]: {
            title: '',
            subtitle: t`Couldn't load history`
        }
    }[historyStatus];

    const handleAddAccount = () => void router.push('/create-account');

    const addAccountButton =
        historyStatus === WealthHistoryStatusEnum.NONE ? (
            <Button
                className="mt-lg max-w-full rounded-full px-5xl"
                variant="cta"
                size="sm"
                leftIcon={UserIconNameEnum.Plus}
                content={t`Add account`}
                maxFontSizeMultiplier={TITLE_MAX_FONT_SIZE_MULTIPLIER}
                onPress={handleAddAccount}
                testID={WealthSelector.AddAccount}
            />
        ) : null;

    const title = isNotEmptyString(copy.title) ? (
        <Text
            className="text-primary text-center text-[15px] font-semibold"
            numberOfLines={2}
            maxFontSizeMultiplier={TITLE_MAX_FONT_SIZE_MULTIPLIER}
        >
            {copy.title}
        </Text>
    ) : null;

    return (
        <View className="w-full" testID={WealthSelector.ChartEmpty}>
            <View className="w-full items-center justify-center gap-y-xs overflow-hidden px-7xl" style={STATUS_STYLE}>
                {title}
                <Text
                    className="text-secondary-foreground text-center text-[13px]"
                    numberOfLines={2}
                    maxFontSizeMultiplier={FOOTNOTE_MAX_FONT_SIZE_MULTIPLIER}
                >
                    {copy.subtitle}
                </Text>
                {addAccountButton}
            </View>
            <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                <CurrencyMarketChartTimeline startLabel=" " endLabel=" " maxFontSizeMultiplier={ROW_MAX_FONT_SIZE_MULTIPLIER} />
            </View>
        </View>
    );
};
