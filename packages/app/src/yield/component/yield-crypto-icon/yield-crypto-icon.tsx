import { Suspense } from 'react';
import { View } from 'react-native';

import { LazyCryptoCurrencyIcon } from '../../../@generic/component/lazy-crypto-currency-icon/lazy-crypto-currency-icon';

interface Props {
    readonly code: string;
}

const ICON_SIZE = 36;
const FALLBACK_STYLE = { width: ICON_SIZE, height: ICON_SIZE };

export const YieldCryptoIcon = ({ code }: Props) => (
    <Suspense fallback={<View className="rounded-full bg-surface-disc" style={FALLBACK_STYLE} />}>
        <LazyCryptoCurrencyIcon code={code} size={ICON_SIZE} />
    </Suspense>
);
