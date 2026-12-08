import { useAtomValue } from '@effect/atom-react/Hooks';
import { Trans } from '@lingui/react/macro';
import { Text, View } from 'react-native';

import { useProtectedAmountLabel } from '../../../@generic/hook/use-protected-amount-label.hook';
import { toTrueMinus } from '../../../@generic/utils/to-true-minus.util';
import { defaultInstrumentAtom } from '../../../settings/constants/settings-atoms.constant';
import { WealthSelector } from '../../selector/wealth.selector';

import type { NetWorthPointInterface } from '@budgie/market';

interface Props {
    readonly point: Pick<NetWorthPointInterface, 'assets' | 'liabilities'>;
}

export const WealthSplit = ({ point }: Props) => {
    const { symbol } = useAtomValue(defaultInstrumentAtom);
    const formatAmount = useProtectedAmountLabel();

    return (
        <View className="flex-row gap-x-xl">
            <View className="flex-1 gap-y-xxs">
                <Text className="text-secondary-foreground text-[13px]">
                    <Trans>Assets</Trans>
                </Text>
                <Text
                    className="text-primary text-[17px] font-semibold tabular-nums"
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    testID={WealthSelector.Assets}
                >
                    {formatAmount(point.assets, symbol)}
                </Text>
            </View>
            <View className="flex-1 gap-y-xxs">
                <Text className="text-secondary-foreground text-[13px]">
                    <Trans>Liabilities</Trans>
                </Text>
                <Text
                    className="text-primary text-[17px] font-semibold tabular-nums"
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    testID={WealthSelector.Liabilities}
                >
                    {toTrueMinus(formatAmount(point.liabilities, symbol))}
                </Text>
            </View>
        </View>
    );
};
