import { sampleChartPoints } from '@budgie/market';
import { useLingui } from '@lingui/react/macro';
import { useState } from 'react';
import { View } from 'react-native';

import { LoadingContent } from '../../../@generic/component/loading-content/loading-content';
import { CurrencyMarketChart } from '../../../market-data/component/currency-market-chart/currency-market-chart';
import { MarketChartValueKindEnum } from '../../../market-data/enum/market-chart-value-kind.enum';
import { useMarketChartTimeline } from '../../../market-data/hook/use-market-chart-timeline.hook';
import { WealthRangeEnum } from '../../enum/wealth-range.enum';
import { useWealthRangeStartDay } from '../../hook/use-wealth-range-start-day.hook';
import { useNetWorthSeriesQuery } from '../../query/use-net-worth-series.query';
import { WealthSelector } from '../../selector/wealth.selector';
import { WealthChartStatus } from '../wealth-chart-status/wealth-chart-status';
import { WealthHero } from '../wealth-hero/wealth-hero';
import { WealthRangeControl } from '../wealth-range-control/wealth-range-control';
import { WealthSplit } from '../wealth-split/wealth-split';

const MIN_CHART_POINTS = 2;
const EMPTY_POINT = { day: '', value: 0, assets: 0, liabilities: 0, isEstimated: false };

export const WealthOverview = () => {
    const { t } = useLingui();

    const [range, setRange] = useState(WealthRangeEnum.YEAR);
    const [scrubIndex, setScrubIndex] = useState<number | null>(null);

    const rangeStartDay = useWealthRangeStartDay(range);
    const { points, isLoading } = useNetWorthSeriesQuery(rangeStartDay);

    const lastPoint = points.at(-1) ?? EMPTY_POINT;
    const rangePoints = sampleChartPoints(points);
    const chartPoints = rangePoints.map(point => ({ price: point.value, priceDate: point.day, isEstimated: point.isEstimated }));
    const selectedPoint = rangePoints.at(scrubIndex ?? -1) ?? lastPoint;
    const { startLabel, endLabel } = useMarketChartTimeline(chartPoints.at(0), chartPoints.at(-1));
    const rangeLabels: Record<WealthRangeEnum, string> = {
        [WealthRangeEnum.MONTH]: t`Past month`,
        [WealthRangeEnum.THREE_MONTHS]: t`Past 3 months`,
        [WealthRangeEnum.YEAR_TO_DATE]: t`Year to date`,
        [WealthRangeEnum.YEAR]: t`Past year`,
        [WealthRangeEnum.ALL]: t`All time`
    };
    const hasChart = chartPoints.length >= MIN_CHART_POINTS;
    const isWholeSeriesShort = !isLoading && points.length < MIN_CHART_POINTS && points.at(0)?.day !== rangeStartDay;

    const handleRangeChange = (nextRange: WealthRangeEnum) => {
        setScrubIndex(null);
        setRange(nextRange);
    };

    return (
        <View className="gap-y-xl">
            <LoadingContent isLoading={isLoading} className="gap-y-3xl">
                <WealthHero
                    point={selectedPoint}
                    baseValue={rangePoints.at(0)?.value ?? lastPoint.value}
                    rangeLabel={rangeLabels[range]}
                    latestDay={lastPoint.day}
                />

                {hasChart ? (
                    <CurrencyMarketChart
                        prices={chartPoints}
                        selectedIndex={scrubIndex}
                        rangeLabel={rangeLabels[range]}
                        startLabel={startLabel}
                        endLabel={endLabel}
                        testID={WealthSelector.Chart}
                        valueKind={MarketChartValueKindEnum.NET_WORTH}
                        onScrub={setScrubIndex}
                    />
                ) : (
                    <WealthChartStatus />
                )}

                <WealthSplit point={selectedPoint} />
            </LoadingContent>

            <WealthRangeControl value={range} disabled={isWholeSeriesShort} onChange={handleRangeChange} />
        </View>
    );
};
