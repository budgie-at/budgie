import { plural } from '@lingui/core/macro';
import { useLingui } from '@lingui/react/macro';
import { Text } from 'react-native';

import { HapticPressable } from '../../../@generic/component/haptic-pressable/haptic-pressable';
import { TransactionRowSurface } from '../../../transaction/components/transaction-row-surface/transaction-row-surface';
import { TransactionListRowPositionEnum } from '../../../transaction/enum/transaction-list-row-position.enum';
import { PassiveIncomeSelector } from '../../selector/passive-income.selector';

interface Props {
    readonly count: number;
    readonly onPress: () => void;
}

export const YieldShowMoreRow = ({ count, onPress }: Props) => {
    const { t } = useLingui();

    return (
        <TransactionRowSurface position={TransactionListRowPositionEnum.LAST}>
            <HapticPressable
                pressedScale={1}
                className="items-center px-3xl py-xl active:opacity-70"
                accessibilityRole="button"
                testID={PassiveIncomeSelector.ShowMore}
                onPress={onPress}
            >
                <Text className="text-md font-semibold text-primary">
                    {t({ message: plural(count, { one: 'Show # more payout', other: 'Show # more payouts' }) })}
                </Text>
            </HapticPressable>
        </TransactionRowSurface>
    );
};
