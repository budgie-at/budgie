import { useUniwind } from 'uniwind';

import { isNumber } from '@rnw-community/shared';

import { StyledLine } from '../../../@generic/component/styled-line/styled-line';
import { useIsAmountProtected } from '../../../@generic/hook/use-is-amount-protected.hook';
import { MarketChartValueKindEnum } from '../../enum/market-chart-value-kind.enum';

import type { MarketChartGeometryInterface } from '../../interface/market-chart-geometry.interface';

interface Props {
    readonly geometry: Pick<MarketChartGeometryInterface, 'firstX' | 'lastX' | 'baselineY' | 'zeroY'>;
    readonly valueKind: MarketChartValueKindEnum;
}

const BASELINE_DASH = '2 4';
const LIGHT_ZERO_LINE_OPACITY = 0.75;
const DARK_ZERO_LINE_OPACITY = 0.6;

export const CurrencyMarketChartGuide = ({ geometry, valueKind }: Props) => {
    const { theme } = useUniwind();
    const isAmountProtected = useIsAmountProtected();

    const zeroLineOpacity = theme === 'dark' ? DARK_ZERO_LINE_OPACITY : LIGHT_ZERO_LINE_OPACITY;

    if (valueKind === MarketChartValueKindEnum.PRICE) {
        return (
            <StyledLine
                x1={geometry.firstX}
                y1={geometry.baselineY}
                x2={geometry.lastX}
                y2={geometry.baselineY}
                strokeClassName="accent-secondary-foreground"
                strokeWidth={1}
                strokeDasharray={BASELINE_DASH}
            />
        );
    }

    return isNumber(geometry.zeroY) && !isAmountProtected ? (
        <StyledLine
            x1={geometry.firstX}
            y1={geometry.zeroY}
            x2={geometry.lastX}
            y2={geometry.zeroY}
            strokeClassName="accent-secondary-foreground"
            strokeOpacity={zeroLineOpacity}
            strokeWidth={0.5}
        />
    ) : null;
};
