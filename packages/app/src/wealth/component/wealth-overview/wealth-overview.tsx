import { sampleChartPoints } from '@budgie/market';
import { useLingui } from '@lingui/react/macro';
import { useState } from 'react';
import { View } from 'react-native';

import { isDefined } from '@rnw-community/shared';

import { LoadingContent } from '../../../@generic/component/loading-content/loading-content';
import { WealthHistoryStatusEnum } from '../../enum/wealth-history-status.enum';
import { WealthRangeEnum } from '../../enum/wealth-range.enum';
import { useNetWorthSeriesQuery } from '../../query/use-net-worth-series.query';
import { WealthChart } from '../wealth-chart/wealth-chart';
import { WealthEstimateNote } from '../wealth-estimate-note/wealth-estimate-note';
import { WealthHeroChange } from '../wealth-hero-change/wealth-hero-change';
import { WealthHeroFigure } from '../wealth-hero-figure/wealth-hero-figure';
import { WealthRangeControl } from '../wealth-range-control/wealth-range-control';
import { WealthSplit } from '../wealth-split/wealth-split';

const MIN_CHART_POINTS = 2;
const SHOWN_RANGE_PROPS = { pointerEvents: 'auto', accessibilityElementsHidden: false, importantForAccessibility: 'auto' } as const;
const HIDDEN_RANGE_PROPS = {
    pointerEvents: 'none',
    accessibilityElementsHidden: true,
    importantForAccessibility: 'no-hide-descendants',
    className: 'opacity-0'
} as const;

export const WealthOverview = () => {
    const { t } = useLingui();

    const [range, setRange] = useState(WealthRangeEnum.YEAR);
    const [scrubIndex, setScrubIndex] = useState<number | null>(null);

    const { points, latestPoint, shownRange, shownStartDay, historyStatus, isLoading } = useNetWorthSeriesQuery(range);

    const rangePoints = sampleChartPoints(points);
    const chartPoints = rangePoints.map(point => ({ price: point.value, priceDate: point.day, isEstimated: point.isSpanEstimated }));
    const scrubbedPoint = isDefined(scrubIndex) ? (rangePoints.at(scrubIndex) ?? null) : null;
    const selectedPoint = scrubbedPoint ?? latestPoint;
    const basePoint = rangePoints.length >= MIN_CHART_POINTS ? (rangePoints.at(0) ?? null) : null;
    const rangeProps = isLoading || historyStatus !== WealthHistoryStatusEnum.AVAILABLE ? HIDDEN_RANGE_PROPS : SHOWN_RANGE_PROPS;
    const rangeLabels: Record<WealthRangeEnum, string> = {
        [WealthRangeEnum.MONTH]: t`Past month`,
        [WealthRangeEnum.THREE_MONTHS]: t`Past 3 months`,
        [WealthRangeEnum.YEAR_TO_DATE]: t`Year to date`,
        [WealthRangeEnum.YEAR]: t`Past year`,
        [WealthRangeEnum.ALL]: t`All time`
    };

    const handleRangeChange = (nextRange: WealthRangeEnum) => {
        setScrubIndex(null);
        setRange(nextRange);
    };

    return (
        <View>
            <LoadingContent isLoading={isLoading}>
                <View className="gap-y-xs px-3xl">
                    <WealthHeroFigure point={selectedPoint} scrubbedDay={scrubbedPoint?.day ?? null} />
                    <WealthHeroChange
                        latestPoint={latestPoint}
                        scrubbedPoint={scrubbedPoint}
                        basePoint={basePoint}
                        rangeLabel={rangeLabels[shownRange]}
                        rangeStartDay={shownStartDay}
                    />
                </View>

                <View className="mt-3xl">
                    <WealthChart
                        points={chartPoints}
                        selectedIndex={scrubIndex}
                        rangeLabel={rangeLabels[shownRange]}
                        historyStatus={historyStatus}
                        onScrub={setScrubIndex}
                    />
                </View>
            </LoadingContent>

            <View className="mt-xl">
                <View {...rangeProps}>
                    <WealthRangeControl value={range} onChange={handleRangeChange} />
                </View>
            </View>

            <LoadingContent isLoading={isLoading} loadingIndicator={null} containerClassName="mt-[28px]">
                <WealthSplit point={selectedPoint} latestDay={latestPoint.day} footer={<WealthEstimateNote points={chartPoints} />} />
            </LoadingContent>
        </View>
    );
};
