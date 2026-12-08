import { LinearGradient, Stop } from 'react-native-svg';

import { isString } from '@rnw-community/shared';

interface Props {
    readonly id: string;
    readonly color: string | number | undefined;
}

const FILL_TOP_OPACITY = 0.1;

export const CurrencyMarketChartFill = ({ id, color }: Props) =>
    isString(color) ? (
        <LinearGradient id={id} x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={color} stopOpacity={FILL_TOP_OPACITY} />
            <Stop offset="1" stopColor={color} stopOpacity={0} />
        </LinearGradient>
    ) : null;
