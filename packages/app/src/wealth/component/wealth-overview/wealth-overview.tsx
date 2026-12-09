import { sampleChartPoints } from '@budgie/market';
import { useState } from 'react';
import { View } from 'react-native';

import { isDefined } from '@rnw-community/shared';

import { LoadingContent } from '../../../@generic/component/loading-content/loading-content';
import { DEFAULT_DECIMAL_PLACES } from '../../../i18n/constant/default-decimal-places.constant';
import { MIN_CHART_POINTS } from '../../../market-data/constant/min-chart-points.constant';
import { roundHalfExpand } from '../../../market-data/utils/round-half-expand.util';
import { WealthHistoryStatusEnum } from '../../enum/wealth-history-status.enum';
import { WealthRangeEnum } from '../../enum/wealth-range.enum';
import { useWealthPeriodLabels } from '../../hook/use-wealth-period-labels.hook';
import { useNetWorthSeriesQuery } from '../../query/use-net-worth-series.query';
import { WealthChart } from '../wealth-chart/wealth-chart';
import { WealthEstimateNote } from '../wealth-estimate-note/wealth-estimate-note';
import { WealthHeroChange } from '../wealth-hero-change/wealth-hero-change';
import { WealthHeroFigure } from '../wealth-hero-figure/wealth-hero-figure';
import { WealthRangeControl } from '../wealth-range-control/wealth-range-control';
import { WealthSplit } from '../wealth-split/wealth-split';

import type { WealthScrubIndexesType } from '../../type/wealth-scrub-indexes.type';

const SHOWN_RANGE_PROPS = { pointerEvents: 'auto', accessibilityElementsHidden: false, importantForAccessibility: 'auto' } as const;
const HIDDEN_RANGE_PROPS = {
    pointerEvents: 'none',
    accessibilityElementsHidden: true,
    importantForAccessibility: 'no-hide-descendants',
    className: 'opacity-0'
} as const;

export const WealthOverview = () => {
    const [range, setRange] = useState(WealthRangeEnum.YEAR);
    const [scrubIndexes, setScrubIndexes] = useState<WealthScrubIndexesType>({});

    const { points, latestPoint, shownRange, shownStartDay, historyStatus, isLoading } = useNetWorthSeriesQuery(range);

    const scrubIndex = scrubIndexes[shownRange] ?? null;
    const rangePoints = sampleChartPoints(points);
    const chartPoints = rangePoints.map(point => ({
        price: roundHalfExpand(point.value, DEFAULT_DECIMAL_PLACES),
        priceDate: point.day,
        isEstimated: point.isSpanEstimated
    }));
    const scrubbedPoint = isDefined(scrubIndex) ? (rangePoints.at(scrubIndex) ?? null) : null;
    const shownPoint = historyStatus === WealthHistoryStatusEnum.UNAVAILABLE ? null : (scrubbedPoint ?? latestPoint);
    const basePoint = rangePoints.length >= MIN_CHART_POINTS ? (rangePoints.at(0) ?? null) : null;
    const rangeProps =
        !isLoading && (historyStatus === WealthHistoryStatusEnum.AVAILABLE || historyStatus === WealthHistoryStatusEnum.UNAVAILABLE)
            ? SHOWN_RANGE_PROPS
            : HIDDEN_RANGE_PROPS;
    const split =
        !isLoading && historyStatus === WealthHistoryStatusEnum.NONE ? null : (
            <LoadingContent isLoading={isLoading} loadingIndicator={null} containerClassName="mt-[28px]">
                <WealthSplit point={shownPoint} latestDay={latestPoint.day} />
            </LoadingContent>
        );
    const periodLabel = useWealthPeriodLabels(shownRange, basePoint?.day ?? null, shownStartDay);

    const handleRangeChange = (nextRange: WealthRangeEnum) => {
        setScrubIndexes({});
        setRange(nextRange);
    };

    const handleScrub = (index: number | null) => {
        setScrubIndexes({ [shownRange]: index });
    };

    return (
        <View>
            <LoadingContent isLoading={isLoading}>
                <View className="gap-y-xs px-3xl">
                    <WealthHeroFigure point={shownPoint} scrubbedDay={scrubbedPoint?.day ?? null} />
                    <WealthHeroChange
                        latestPoint={latestPoint}
                        scrubbedPoint={scrubbedPoint}
                        basePoint={basePoint}
                        periodLabel={periodLabel}
                    />
                </View>

                <View className="mt-3xl">
                    <WealthChart
                        points={chartPoints}
                        selectedIndex={scrubIndex}
                        rangeLabel={periodLabel}
                        historyStatus={historyStatus}
                        onScrub={handleScrub}
                    />
                    <WealthEstimateNote points={chartPoints} />
                </View>
            </LoadingContent>

            <View className="mt-xl">
                <View {...rangeProps}>
                    <WealthRangeControl value={range} onChange={handleRangeChange} />
                </View>
            </View>

            {split}
        </View>
    );
};
