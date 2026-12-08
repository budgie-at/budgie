import { isNumber } from '@rnw-community/shared';

import { StyledLine } from '../../../@generic/component/styled-line/styled-line';
import { MarketChartValueKindEnum } from '../../enum/market-chart-value-kind.enum';

import type { MarketChartGeometryInterface } from '../../interface/market-chart-geometry.interface';

interface Props {
    readonly geometry: Pick<MarketChartGeometryInterface, 'firstX' | 'lastX' | 'baselineY' | 'zeroY'>;
    readonly valueKind: MarketChartValueKindEnum;
}

const BASELINE_DASH = '2 4';

export const CurrencyMarketChartGuide = ({ geometry, valueKind }: Props) => {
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

    return isNumber(geometry.zeroY) ? (
        <StyledLine
            x1={geometry.firstX}
            y1={geometry.zeroY}
            x2={geometry.lastX}
            y2={geometry.zeroY}
            strokeClassName="accent-surface-separator"
            strokeWidth={1}
        />
    ) : null;
};
