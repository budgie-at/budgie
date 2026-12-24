import { LinearGradient, Stop } from 'react-native-svg';
import { useUniwind } from 'uniwind';

import { isNumber, isString } from '@rnw-community/shared';

interface Props {
    readonly id: string;
    readonly color: string | number | undefined;
    readonly zeroStop: number | null;
}

const LIGHT_FILL_TOP_OPACITY = 0.2;
const DARK_FILL_TOP_OPACITY = 0.28;

export const CurrencyMarketChartFill = ({ id, color, zeroStop }: Props) => {
    const { theme } = useUniwind();

    const topOpacity = theme === 'dark' ? DARK_FILL_TOP_OPACITY : LIGHT_FILL_TOP_OPACITY;
    const bottomOpacity = isNumber(zeroStop) ? topOpacity : 0;

    return isString(color) ? (
        <LinearGradient id={id} x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={color} stopOpacity={topOpacity} />
            <Stop offset={zeroStop ?? 1} stopColor={color} stopOpacity={0} />
            <Stop offset="1" stopColor={color} stopOpacity={bottomOpacity} />
        </LinearGradient>
    ) : null;
};
