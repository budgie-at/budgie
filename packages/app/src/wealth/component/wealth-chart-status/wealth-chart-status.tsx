import { UserIconNameEnum } from '@budgie/contracts';
import { useLingui } from '@lingui/react/macro';
import { router } from 'expo-router';
import { Text, View } from 'react-native';

import { isNotEmptyString } from '@rnw-community/shared';

import { Button } from '../../../@generic/component/button/button';
import { FOOTNOTE_MAX_FONT_SIZE_MULTIPLIER } from '../../../@generic/constant/footnote-max-font-size-multiplier.constant';
import { TITLE_MAX_FONT_SIZE_MULTIPLIER } from '../../../@generic/constant/title-max-font-size-multiplier.constant';
import { MARKET_CHART_HEIGHTS } from '../../../market-data/constant/market-chart-heights.constant';
import { MarketChartValueKindEnum } from '../../../market-data/enum/market-chart-value-kind.enum';
import { WealthHistoryStatusEnum } from '../../enum/wealth-history-status.enum';
import { WealthSelector } from '../../selector/wealth.selector';

interface Props {
    readonly historyStatus: WealthHistoryStatusEnum;
}

const STATUS_STYLE = { height: MARKET_CHART_HEIGHTS[MarketChartValueKindEnum.NET_WORTH] };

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
            className="text-secondary-foreground text-center text-[15px] font-semibold"
            numberOfLines={2}
            maxFontSizeMultiplier={TITLE_MAX_FONT_SIZE_MULTIPLIER}
        >
            {copy.title}
        </Text>
    ) : null;

    return (
        <View
            className="w-full items-center justify-center gap-y-xs overflow-hidden px-7xl"
            style={STATUS_STYLE}
            testID={WealthSelector.ChartEmpty}
        >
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
    );
};
