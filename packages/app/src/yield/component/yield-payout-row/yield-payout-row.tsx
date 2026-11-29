import { TransactionTypeEnum, UserIconNameEnum } from '@budgie/contracts';
import { router } from 'expo-router';
import { Text, View } from 'react-native';

import { isDefined, isNotEmptyString } from '@rnw-community/shared';

import { HapticPressable } from '../../../@generic/component/haptic-pressable/haptic-pressable';
import { Icon } from '../../../@generic/component/icon/icon';
import { ROW_MAX_FONT_SIZE_MULTIPLIER } from '../../../@generic/constant/row-max-font-size-multiplier.constant';
import { useFormatDate } from '../../../i18n/hook/use-format-date.hook';
import { TransactionAmount } from '../../../transaction/components/transaction-amount/transaction-amount';
import { TransactionRowSurface } from '../../../transaction/components/transaction-row-surface/transaction-row-surface';
import { TransactionSecondaryAmount } from '../../../transaction/components/transaction-secondary-amount/transaction-secondary-amount';
import { useTransactionRowTitle } from '../../../transaction/hook/use-transaction-row-title.hook';
import { findYieldLandingAccount } from '../../../transaction/utils/find-yield-landing-account.util';
import { getTransactionHref } from '../../../transaction/utils/get-transaction-href.util';
import { YIELD_SOURCE_FOCUS } from '../../constant/yield-source-focus.constant';
import { PassiveIncomeSelector } from '../../selector/passive-income.selector';

import type { TransactionListRowPositionEnum } from '../../../transaction/enum/transaction-list-row-position.enum';
import type { TransactionWithRelationsEntityInterface } from '@budgie/contracts';

const PAYOUT_SEPARATOR_INSET = 16;

interface Props {
    readonly transaction: TransactionWithRelationsEntityInterface;
    readonly isUnassigned: boolean;
    readonly rowPosition: TransactionListRowPositionEnum;
    readonly accountId: number | null;
    readonly memo: string | null;
}

export const YieldPayoutRow = ({ transaction, isUnassigned, rowPosition, accountId, memo }: Props) => {
    const title = useTransactionRowTitle(transaction);
    const { formatMonthAndDayAndOptionalYear } = useFormatDate();

    const handlePress = () => {
        if (isUnassigned && transaction.type === TransactionTypeEnum.INCOME) {
            router.push({ pathname: '/transactions/[id]/income', params: { id: String(transaction.id), focus: YIELD_SOURCE_FOCUS } });

            return;
        }

        router.push(getTransactionHref(transaction));
    };

    const date = formatMonthAndDayAndOptionalYear(transaction.operatedAt);
    const landingTitle = findYieldLandingAccount(transaction)?.title;
    const isHoldingScope = isDefined(accountId);
    const primary = isHoldingScope ? date : title;
    const memoText = isDefined(memo) ? title : null;
    const secondary = isHoldingScope ? memoText : [date, landingTitle].filter(isDefined).join(' · ');

    const detail = isNotEmptyString(secondary) ? (
        <Text className="text-[15px] text-secondary-foreground" numberOfLines={1} maxFontSizeMultiplier={ROW_MAX_FONT_SIZE_MULTIPLIER}>
            {secondary}
        </Text>
    ) : null;

    return (
        <TransactionRowSurface position={rowPosition} separatorInset={PAYOUT_SEPARATOR_INSET}>
            <HapticPressable
                pressedScale={1}
                className="flex-row items-center gap-x-xl px-3xl py-lg active:opacity-70"
                accessibilityRole="button"
                testID={PassiveIncomeSelector.Payout(transaction.id)}
                onPress={handlePress}
            >
                <View className="min-w-0 flex-1 gap-y-xxs">
                    <Text
                        className="text-[17px] font-semibold text-primary"
                        numberOfLines={1}
                        maxFontSizeMultiplier={ROW_MAX_FONT_SIZE_MULTIPLIER}
                    >
                        {primary}
                    </Text>
                    {detail}
                </View>
                <View className="items-end gap-y-xxs">
                    <TransactionAmount transaction={transaction} accountId={accountId} />
                    <TransactionSecondaryAmount transaction={transaction} accountId={accountId} />
                </View>
                <Icon icon={UserIconNameEnum.ChevronRight} size={16} className="text-secondary-foreground" />
            </HapticPressable>
        </TransactionRowSurface>
    );
};
