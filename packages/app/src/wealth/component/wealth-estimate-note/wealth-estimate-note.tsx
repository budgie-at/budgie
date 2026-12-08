import { Trans } from '@lingui/react/macro';
import { Text } from 'react-native';

import { FOOTNOTE_MAX_FONT_SIZE_MULTIPLIER } from '../../../@generic/constant/footnote-max-font-size-multiplier.constant';
import { MIN_CHART_POINTS } from '../../constant/min-chart-points.constant';

import type { MarketChartPointInterface } from '../../../market-data/interface/market-chart-point.interface';

interface Props {
    readonly points: readonly Pick<MarketChartPointInterface, 'isEstimated'>[];
}

export const WealthEstimateNote = ({ points }: Props) =>
    points.length >= MIN_CHART_POINTS && points.some(point => point.isEstimated === true) ? (
        <Text
            className="text-secondary-foreground px-3xl pt-md text-[13px] leading-[18px]"
            numberOfLines={3}
            maxFontSizeMultiplier={FOOTNOTE_MAX_FONT_SIZE_MULTIPLIER}
        >
            <Trans>Dashed line: estimated values</Trans>
        </Text>
    ) : null;
