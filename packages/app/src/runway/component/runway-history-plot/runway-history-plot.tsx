import { parseISO } from 'date-fns/parseISO';
import { View } from 'react-native';
import Svg from 'react-native-svg';

import { isDefined } from '@rnw-community/shared';

import { StyledLine } from '../../../@generic/component/styled-line/styled-line';
import { useI18nContext } from '../../../i18n/context/i18n.context';
import {
    RUNWAY_HISTORY_BAR_AREA_HEIGHT,
    RUNWAY_HISTORY_BAR_GAP,
    RUNWAY_HISTORY_CHART_WIDTH,
    RUNWAY_HISTORY_PLOT_WIDTH,
    RUNWAY_HISTORY_PLOT_TOP
} from '../../constant/runway-history.constant';
import { findRunwaySpike } from '../../utils/find-runway-spike.util';
import { RunwayHistoryBarLabel } from '../runway-history-bar-label/runway-history-bar-label';
import { RunwayHistoryBars } from '../runway-history-bars/runway-history-bars';
import { RunwayHistoryMedianLine } from '../runway-history-median-line/runway-history-median-line';
import { RunwayHistoryMonthLabel } from '../runway-history-month-label/runway-history-month-label';
import { RunwayHistorySpikeLabel } from '../runway-history-spike-label/runway-history-spike-label';

import type { RunwayHistoryPointInterface } from '../../interface/runway-history-point.interface';

interface Props {
    readonly series: readonly RunwayHistoryPointInterface[];
    readonly burn: number;
}

const CHART_HEIGHT = 108;
const BASELINE_Y = RUNWAY_HISTORY_PLOT_TOP + RUNWAY_HISTORY_BAR_AREA_HEIGHT;
const MONTH_LABEL_Y = CHART_HEIGHT - 4;
const VIEW_BOX = `0 0 ${RUNWAY_HISTORY_CHART_WIDTH} ${CHART_HEIGHT}`;
const CHART_ASPECT_STYLE = { aspectRatio: RUNWAY_HISTORY_CHART_WIDTH / CHART_HEIGHT };
const PLOT_REGION_STYLE = { width: `${(RUNWAY_HISTORY_PLOT_WIDTH / RUNWAY_HISTORY_CHART_WIDTH) * 100}%` } as const;
const MAX_BAR_WIDTH = 16;
const MIN_BAR_WIDTH = 3;
const SLOT_GUTTER_RATIO = 0.3;

export const RunwayHistoryPlot = ({ series, burn }: Props) => {
    const { intl } = useI18nContext();

    const spike = findRunwaySpike(series, burn);
    const maxValue = series.reduce((maximum, row) => Math.max(maximum, row.expense, row.income ?? 0), burn);
    const slotWidth = RUNWAY_HISTORY_PLOT_WIDTH / Math.max(series.length, 1);
    const barWidth = Math.min(MAX_BAR_WIDTH, Math.max((slotWidth * (1 - SLOT_GUTTER_RATIO) - RUNWAY_HISTORY_BAR_GAP) / 2, MIN_BAR_WIDTH));
    const months = series.map((row, index) => ({
        key: row.month,
        label: intl.formatDate(parseISO(row.month), { month: 'short' }),
        centerX: slotWidth * (index + 0.5),
        expense: row.expense,
        income: row.income,
        isSpike: row.month === spike?.month
    }));
    const spikeCenterX = months.find(month => month.isSpike)?.centerX ?? 0;
    const spikeBarX = spikeCenterX - RUNWAY_HISTORY_BAR_GAP / 2 - barWidth / 2;

    return (
        <View className="relative w-full" style={CHART_ASPECT_STYLE}>
            <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" className="size-full">
                <Svg width="100%" height="100%" viewBox={VIEW_BOX}>
                    <StyledLine
                        x1={0}
                        y1={BASELINE_Y}
                        x2={RUNWAY_HISTORY_PLOT_WIDTH}
                        y2={BASELINE_Y}
                        strokeClassName="accent-corner"
                    />
                    {months.map(month => (
                        <RunwayHistoryBars
                            key={month.key}
                            centerX={month.centerX}
                            barWidth={barWidth}
                            baselineY={BASELINE_Y}
                            expense={month.expense}
                            income={month.income}
                            maxValue={maxValue}
                            isSpike={month.isSpike}
                        />
                    ))}
                    <RunwayHistoryMedianLine value={burn} maxValue={maxValue} />
                    {isDefined(spike) ? <RunwayHistorySpikeLabel x={spikeBarX} expense={spike.expense} /> : null}
                    {months.map(month => (
                        <RunwayHistoryMonthLabel
                            key={month.key}
                            x={month.centerX}
                            y={MONTH_LABEL_Y}
                            label={month.label}
                            isSpike={month.isSpike}
                        />
                    ))}
                </Svg>
            </View>
            <View className="absolute inset-y-0 left-0 flex-row" style={PLOT_REGION_STYLE}>
                {months.map(month => (
                    <RunwayHistoryBarLabel key={month.key} month={month.label} expense={month.expense} income={month.income} />
                ))}
            </View>
        </View>
    );
};
