import { plural } from '@lingui/core/macro';
import { useLingui } from '@lingui/react/macro';
import { Text } from 'react-native';

import { HapticPressable } from '../../../@generic/component/haptic-pressable/haptic-pressable';
import { PassiveIncomeSelector } from '../../selector/passive-income.selector';
import { YieldRowSurface } from '../yield-row-surface/yield-row-surface';

import type { TransactionListRowPositionEnum } from '../../../transaction/enum/transaction-list-row-position.enum';

interface Props {
    readonly count: number;
    readonly position: TransactionListRowPositionEnum;
    readonly onPress: () => void;
}

export const YieldShowMoreRow = ({ count, position, onPress }: Props) => {
    const { t } = useLingui();

    return (
        <YieldRowSurface position={position}>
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
        </YieldRowSurface>
    );
};
