import { Trans } from '@lingui/react/macro';
import { Text } from 'react-native';

import { ROW_MAX_FONT_SIZE_MULTIPLIER } from '../../../@generic/constant/row-max-font-size-multiplier.constant';
import { MARKET_CHART_PADDING_X } from '../../../market-data/constant/market-chart-padding-x.constant';
import { MIN_CHART_POINTS } from '../../constant/min-chart-points.constant';

import type { MarketChartPointInterface } from '../../../market-data/interface/market-chart-point.interface';

interface Props {
    readonly points: readonly Pick<MarketChartPointInterface, 'isEstimated'>[];
}

const NOTE_STYLE = { paddingHorizontal: MARKET_CHART_PADDING_X };

export const WealthEstimateNote = ({ points }: Props) =>
    points.length >= MIN_CHART_POINTS && points.some(point => point.isEstimated === true) ? (
        <Text
            className="text-secondary-foreground pt-xs text-[12px] leading-[16px]"
            style={NOTE_STYLE}
            numberOfLines={3}
            maxFontSizeMultiplier={ROW_MAX_FONT_SIZE_MULTIPLIER}
        >
            <Trans>Dashed line: estimated values</Trans>
        </Text>
    ) : null;
