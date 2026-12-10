import { useState } from 'react';
import { View } from 'react-native';

import { isDefined } from '@rnw-community/shared';

import { LoadingContent } from '../../../@generic/component/loading-content/loading-content';
import { MIN_CHART_POINTS } from '../../../market-data/constant/min-chart-points.constant';
import { WealthHistoryStatusEnum } from '../../enum/wealth-history-status.enum';
import { WealthChart } from '../wealth-chart/wealth-chart';
import { WealthEstimateNote } from '../wealth-estimate-note/wealth-estimate-note';
import { WealthHeroChange } from '../wealth-hero-change/wealth-hero-change';
import { WealthHeroFigure } from '../wealth-hero-figure/wealth-hero-figure';
import { WealthSplit } from '../wealth-split/wealth-split';

import type { MarketChartPointInterface } from '../../../market-data/interface/market-chart-point.interface';
import type { WealthRangeEnum } from '../../enum/wealth-range.enum';
import type { WealthScrubIndexesType } from '../../type/wealth-scrub-indexes.type';
import type { NetWorthPointInterface } from '@budgie/market';
import type { ReactNode } from 'react';

interface Props {
    readonly rangePoints: readonly NetWorthPointInterface[];
    readonly chartPoints: readonly MarketChartPointInterface[];
    readonly latestPoint: NetWorthPointInterface;
    readonly shownRange: WealthRangeEnum;
    readonly periodLabel: string;
    readonly historyStatus: WealthHistoryStatusEnum;
    readonly isLoading: boolean;
    readonly children: ReactNode;
}

export const WealthScrubDisplay = ({
    rangePoints,
    chartPoints,
    latestPoint,
    shownRange,
    periodLabel,
    historyStatus,
    isLoading,
    children
}: Props) => {
    const [scrubIndexes, setScrubIndexes] = useState<WealthScrubIndexesType>({});

    const scrubIndex = scrubIndexes[shownRange] ?? null;
    const scrubbedPoint = isDefined(scrubIndex) ? (rangePoints.at(scrubIndex) ?? null) : null;
    const shownPoint = historyStatus === WealthHistoryStatusEnum.UNAVAILABLE ? null : (scrubbedPoint ?? latestPoint);
    const basePoint = rangePoints.length >= MIN_CHART_POINTS ? (rangePoints.at(0) ?? null) : null;
    const split =
        !isLoading && historyStatus === WealthHistoryStatusEnum.NONE ? null : (
            <LoadingContent isLoading={isLoading} loadingIndicator={null} containerClassName="mt-[28px]">
                <WealthSplit point={shownPoint} latestDay={latestPoint.day} />
            </LoadingContent>
        );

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

            {children}

            {split}
        </View>
    );
};
