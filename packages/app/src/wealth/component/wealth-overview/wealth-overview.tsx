import { sampleChartPoints } from '@budgie/market';
import { useState } from 'react';
import { View } from 'react-native';

import { IS_VIEW_COLLAPSABLE } from '../../../@generic/constant/is-view-collapsable.constant';
import { roundHalfExpand } from '../../../@generic/utils/round-half-expand.util';
import { DEFAULT_DECIMAL_PLACES } from '../../../i18n/constant/default-decimal-places.constant';
import { MIN_CHART_POINTS } from '../../../market-data/constant/min-chart-points.constant';
import { WealthHistoryStatusEnum } from '../../enum/wealth-history-status.enum';
import { WealthRangeEnum } from '../../enum/wealth-range.enum';
import { useWealthPeriodLabels } from '../../hook/use-wealth-period-labels.hook';
import { useNetWorthSeriesQuery } from '../../query/use-net-worth-series.query';
import { WealthRangeControl } from '../wealth-range-control/wealth-range-control';
import { WealthScrubDisplay } from '../wealth-scrub-display/wealth-scrub-display';

const SHOWN_RANGE_PROPS = { pointerEvents: 'auto', accessibilityElementsHidden: false, importantForAccessibility: 'auto' } as const;
const HIDDEN_RANGE_PROPS = {
    pointerEvents: 'none',
    accessibilityElementsHidden: true,
    importantForAccessibility: 'no-hide-descendants',
    className: 'opacity-0'
} as const;

export const WealthOverview = () => {
    const [range, setRange] = useState(WealthRangeEnum.YEAR);
    const [rangeVersion, setRangeVersion] = useState(0);

    const handleRangeChange = (nextRange: WealthRangeEnum) => {
        setRange(nextRange);
        setRangeVersion(previous => previous + 1);
    };

    const { points, latestPoint, shownRange, shownStartDay, historyStatus, isLoading } = useNetWorthSeriesQuery(range);

    const rangePoints = sampleChartPoints(points);
    const chartPoints = rangePoints.map(point => ({
        price: roundHalfExpand(point.value, DEFAULT_DECIMAL_PLACES),
        priceDate: point.day,
        isEstimated: point.isSpanEstimated
    }));
    const basePoint = rangePoints.length >= MIN_CHART_POINTS ? (rangePoints.at(0) ?? null) : null;
    const rangeProps =
        !isLoading && (historyStatus === WealthHistoryStatusEnum.AVAILABLE || historyStatus === WealthHistoryStatusEnum.UNAVAILABLE)
            ? SHOWN_RANGE_PROPS
            : HIDDEN_RANGE_PROPS;
    const periodLabel = useWealthPeriodLabels(shownRange, basePoint?.day ?? null, shownStartDay);

    return (
        <WealthScrubDisplay
            rangePoints={rangePoints}
            chartPoints={chartPoints}
            latestPoint={latestPoint}
            rangeVersion={rangeVersion}
            periodLabel={periodLabel}
            historyStatus={historyStatus}
            isLoading={isLoading}
        >
            <View className="mt-xl">
                <View collapsable={IS_VIEW_COLLAPSABLE} {...rangeProps}>
                    <WealthRangeControl value={range} onChange={handleRangeChange} />
                </View>
            </View>
        </WealthScrubDisplay>
    );
};
