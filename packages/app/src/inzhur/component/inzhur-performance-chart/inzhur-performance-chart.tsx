import { InzhurGainRangeEnum } from '@budgie/sync';
import { useLingui } from '@lingui/react/macro';
import { useState } from 'react';
import { Text, View } from 'react-native';

import { testID as testIDProps } from '../../../@generic/utils/test-id.util';
import { CurrencyMarketChart } from '../../../market-data/component/currency-market-chart/currency-market-chart';
import { MIN_CHART_POINTS } from '../../../market-data/constant/min-chart-points.constant';
import { useMarketChartTimeline } from '../../../market-data/hook/use-market-chart-timeline.hook';
import { useInzhurChartScrub } from '../../hook/use-inzhur-chart-scrub.hook';
import { useInzhurChartSummary } from '../../hook/use-inzhur-chart-summary.hook';
import { InzhurSelector } from '../../selector/inzhur.selector';
import { InzhurRangeControl } from '../inzhur-range-control/inzhur-range-control';

import type { InzhurRangedGainInterface, InzhurValuePointInterface } from '@budgie/sync';

interface Props {
    readonly points: readonly InzhurValuePointInterface[];
    readonly gains: readonly InzhurRangedGainInterface[];
    readonly subject: string;
    readonly caption: string;
    readonly testID: string;
}

export const InzhurPerformanceChart = ({ points, gains, subject, caption, testID }: Props) => {
    const { t } = useLingui();
    const [range, setRange] = useState(InzhurGainRangeEnum.ALL);

    const offeredGains = gains.filter(gain => points.filter(point => point.date >= gain.startDate).length >= MIN_CHART_POINTS);
    const rangeStart = offeredGains.find(gain => gain.range === range)?.startDate ?? points.at(0)?.date ?? '';
    const rangePoints = points.filter(point => point.date >= rangeStart);
    const prices = rangePoints.map(point => ({ price: point.value, priceDate: point.date }));
    const { startLabel, endLabel } = useMarketChartTimeline(prices.at(0), prices.at(-1));
    const summary = useInzhurChartSummary(rangePoints, rangeStart, subject);
    const { scrubIndex, handleScrub } = useInzhurChartScrub(rangePoints);
    const rangeLabels = {
        [InzhurGainRangeEnum.MONTH]: t`1M`,
        [InzhurGainRangeEnum.THREE_MONTHS]: t`3M`,
        [InzhurGainRangeEnum.ALL]: t`All`
    };
    const segments = offeredGains.map(gain => ({
        value: gain.range,
        label: rangeLabels[gain.range],
        ...testIDProps(testID, InzhurSelector.ChartRange, gain.range)
    }));

    const handleRangeChange = (nextRange: InzhurGainRangeEnum) => {
        handleScrub(null);
        setRange(nextRange);
    };

    if (prices.length < MIN_CHART_POINTS) {
        return null;
    }

    return (
        <View className="gap-y-md self-stretch">
            <Text className="px-xs text-[13px] leading-[18px] text-secondary-foreground">{caption}</Text>
            <CurrencyMarketChart
                prices={prices}
                selectedIndex={scrubIndex}
                rangeLabel={summary}
                startLabel={startLabel}
                endLabel={endLabel}
                testID={testID}
                onScrub={handleScrub}
            />
            {segments.length > 1 ? <InzhurRangeControl segments={segments} value={range} onChange={handleRangeChange} /> : null}
        </View>
    );
};
