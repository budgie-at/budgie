import { useLingui } from '@lingui/react/macro';
import { use } from 'react';
import { useWindowDimensions } from 'react-native';

import { isDefined } from '@rnw-community/shared';

import { PROTECTED_AMOUNT_PLACEHOLDER } from '../../@generic/constant/protected-amount-placeholder.constant';
import { useIsAmountProtected } from '../../@generic/hook/use-is-amount-protected.hook';
import { YIELD_AXIS_GUTTER } from '../constant/yield-axis-gutter.constant';
import { YIELD_AXIS_MAX_FONT_SIZE_MULTIPLIER } from '../constant/yield-axis-max-font-size-multiplier.constant';
import { YIELD_PLOT_HEIGHT } from '../constant/yield-plot-height.constant';
import { YIELD_STACK_GROUPS } from '../constant/yield-stack-groups.constant';
import { YieldScreenContext } from '../context/yield-screen.context';
import { YieldChartModeEnum } from '../enum/yield-chart-mode.enum';
import { buildYieldAxisLabels } from '../utils/build-yield-axis-labels.util';
import { buildYieldSummaryAxis } from '../utils/build-yield-summary-axis.util';
import { formatYieldAxisAmount } from '../utils/format-yield-axis-amount.util';

import { useFormatYieldNumber } from './use-format-yield-number.hook';
import { useYieldCompactSuffix } from './use-yield-compact-suffix.hook';
import { useYieldSummary } from './use-yield-summary.hook';

import type { YieldAxisInterface } from '../interface/yield-axis.interface';

const GLYPH_WIDTH = 6.4;
const GUTTER_PADDING = 8;
const TAX_LABEL_OFFSET = 13;

export const useYieldAxisLabels = (axis: YieldAxisInterface) => {
    const { t } = useLingui();
    const isAmountProtected = useIsAmountProtected();
    const formatNumber = useFormatYieldNumber();
    const suffixOf = useYieldCompactSuffix();
    const { symbol } = use(YieldScreenContext);
    const { fontScale } = useWindowDimensions();
    const summary = useYieldSummary();

    const buildLabels = (target: YieldAxisInterface) =>
        buildYieldAxisLabels(target, YIELD_PLOT_HEIGHT, value =>
            isAmountProtected ? PROTECTED_AMOUNT_PLACEHOLDER : formatYieldAxisAmount(value, symbol, formatNumber, suffixOf)
        );
    const axisLabels = buildLabels(axis);
    const zeroY = axisLabels.find(({ key }) => key === 'zero')?.y ?? YIELD_PLOT_HEIGHT;
    const labels = [
        ...axisLabels,
        ...(axis.bottom < 0
            ? [{ key: 'tax', y: zeroY + TAX_LABEL_OFFSET * Math.min(fontScale, YIELD_AXIS_MAX_FONT_SIZE_MULTIPLIER), text: t`Tax` }]
            : [])
    ];
    const stableAxes = isDefined(summary)
        ? Object.values(YieldChartModeEnum).flatMap(mode =>
              [null, ...YIELD_STACK_GROUPS].map(group => buildYieldSummaryAxis(summary, group, mode))
          )
        : [axis];
    const widest = Math.max(...stableAxes.flatMap(buildLabels).map(({ text }) => text.length), ...labels.map(({ text }) => text.length));
    const gutter = Math.max(
        Math.ceil(widest * GLYPH_WIDTH * Math.min(fontScale, YIELD_AXIS_MAX_FONT_SIZE_MULTIPLIER)) + GUTTER_PADDING,
        YIELD_AXIS_GUTTER
    );

    return { labels, gutter };
};
