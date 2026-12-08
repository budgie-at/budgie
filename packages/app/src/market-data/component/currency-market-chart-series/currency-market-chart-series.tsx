import { G, Path } from 'react-native-svg';

import { isDefined, isNotEmptyString } from '@rnw-community/shared';

import { StyledPath } from '../../../@generic/component/styled-path/styled-path';

interface Props {
    readonly clipPath: string;
    readonly linePath: string;
    readonly estimatedLinePath: string;
    readonly areaPath: string;
    readonly fill: string | null;
    readonly strokeClassName: string;
    readonly strokeWidth: number;
    readonly opacity: number;
}

const ESTIMATED_DASH = '6 4';

export const CurrencyMarketChartSeries = (props: Props) => {
    const { clipPath, linePath, estimatedLinePath, areaPath, fill, strokeClassName, strokeWidth, opacity } = props;

    return (
        <G clipPath={clipPath} opacity={opacity}>
            {isDefined(fill) && isNotEmptyString(areaPath) ? <Path d={areaPath} fill={fill} /> : null}
            {isNotEmptyString(linePath) ? (
                <StyledPath
                    d={linePath}
                    fill="none"
                    strokeClassName={strokeClassName}
                    strokeWidth={strokeWidth}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                />
            ) : null}
            {isNotEmptyString(estimatedLinePath) ? (
                <StyledPath
                    d={estimatedLinePath}
                    fill="none"
                    strokeClassName={strokeClassName}
                    strokeWidth={strokeWidth}
                    strokeDasharray={ESTIMATED_DASH}
                    strokeLinejoin="round"
                />
            ) : null}
        </G>
    );
};
