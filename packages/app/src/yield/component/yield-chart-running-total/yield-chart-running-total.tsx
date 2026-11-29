import { Trans } from '@lingui/react/macro';
import { use } from 'react';
import { Text, View } from 'react-native';
import Svg from 'react-native-svg';

import { isDefined } from '@rnw-community/shared';

import { StyledPath } from '../../../@generic/component/styled-path/styled-path';
import { FOOTNOTE_MAX_FONT_SIZE_MULTIPLIER } from '../../../@generic/constant/footnote-max-font-size-multiplier.constant';
import { YIELD_PLOT_HEIGHT } from '../../constant/yield-plot-height.constant';
import { YieldScreenContext } from '../../context/yield-screen.context';
import { useYieldAmountLabel } from '../../hook/use-yield-amount-label.hook';
import { buildYieldAxis } from '../../utils/build-yield-axis.util';
import { buildYieldRunningPaths } from '../../utils/build-yield-running-paths.util';
import { buildYieldRunningTotal } from '../../utils/build-yield-running-total.util';
import { resolveYieldChartLabelTop } from '../../utils/resolve-yield-chart-label-top.util';
import { YieldChartAxis } from '../yield-chart-axis/yield-chart-axis';

import type { YieldSummaryInterface } from '@budgie/market';

interface Props {
    readonly width: number;
    readonly summary: YieldSummaryInterface;
}

const LINE_WIDTH = 2;
const PRIOR_WIDTH = 1;
const PRIOR_OPACITY = 0.5;
const AREA_OPACITY = 0.08;
const DASH = '4 4';
const LABEL_MIN_GAP = 16;

export const YieldChartRunningTotal = ({ width, summary }: Props) => {
    const formatAmount = useYieldAmountLabel();
    const { symbol } = use(YieldScreenContext);

    const cumulative = buildYieldRunningTotal(summary.buckets.map(bucket => bucket.total));
    const prior = isDefined(summary.priorTotals) ? buildYieldRunningTotal(summary.priorTotals) : null;
    const axis = buildYieldAxis(Math.max(0, ...cumulative, ...(prior ?? [])), 0);
    const paths = buildYieldRunningPaths({
        cumulative,
        prior,
        estimated: summary.buckets.map(bucket => bucket.isEstimated),
        axisTop: axis.top,
        width,
        height: YIELD_PLOT_HEIGHT
    });
    const endAmount = formatAmount(cumulative.at(-1) ?? 0, symbol);
    const priorAmount = formatAmount(prior?.at(-1) ?? 0, symbol);
    const endStyle = { top: resolveYieldChartLabelTop(paths.endY), right: 0 };
    const priorStyle = { top: resolveYieldChartLabelTop(paths.priorEndY ?? 0), right: 0 };
    const isPriorLabelVisible = isDefined(paths.priorEndY) && Math.abs(priorStyle.top - endStyle.top) >= LABEL_MIN_GAP;

    return (
        <View className="h-[200px]">
            <Svg width={width} height={YIELD_PLOT_HEIGHT}>
                <YieldChartAxis axis={axis} width={width} height={YIELD_PLOT_HEIGHT} />
                <StyledPath d={paths.area} fillClassName="accent-primary" fillOpacity={AREA_OPACITY} />
                <StyledPath
                    d={paths.prior}
                    strokeClassName="accent-secondary-foreground"
                    strokeWidth={PRIOR_WIDTH}
                    strokeOpacity={PRIOR_OPACITY}
                    fill="none"
                />
                <StyledPath d={paths.solid} strokeClassName="accent-primary" strokeWidth={LINE_WIDTH} fill="none" />
                <StyledPath d={paths.dashed} strokeClassName="accent-primary" strokeWidth={LINE_WIDTH} strokeDasharray={DASH} fill="none" />
            </Svg>

            <Text
                maxFontSizeMultiplier={FOOTNOTE_MAX_FONT_SIZE_MULTIPLIER}
                className="absolute text-[11px] font-semibold tabular-nums text-primary"
                style={endStyle}
            >
                {endAmount}
            </Text>

            {isPriorLabelVisible ? (
                <Text
                    maxFontSizeMultiplier={FOOTNOTE_MAX_FONT_SIZE_MULTIPLIER}
                    className="absolute text-[11px] tabular-nums text-secondary-foreground"
                    style={priorStyle}
                >
                    <Trans>prior {priorAmount}</Trans>
                </Text>
            ) : null}
        </View>
    );
};
