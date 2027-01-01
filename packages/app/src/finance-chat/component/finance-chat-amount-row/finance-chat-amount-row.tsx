import { convertFromMicroUnits } from '@budgie/contracts';
import { useLingui } from '@lingui/react/macro';
import { Text, View } from 'react-native';

import { isDefined } from '@rnw-community/shared';

import { ProtectedText } from '../../../@generic/component/protected-text/protected-text';
import { BudgetLimitBar } from '../../../budget/components/budget-limit-bar/budget-limit-bar';
import { BudgetNamedProgressRowHeader } from '../../../budget/components/budget-named-progress-row-header/budget-named-progress-row-header';
import { useDisplayFormatDigits } from '../../../i18n/hook/use-display-format-digits.hook';
import { useFormatDate } from '../../../i18n/hook/use-format-date.hook';

import type { FinanceChatVisualAmountInterface } from '@budgie/finance-chat';

interface Props {
    readonly row: FinanceChatVisualAmountInterface;
    readonly symbol: string;
}

export const FinanceChatAmountRow = ({ row, symbol }: Props) => {
    const { t } = useLingui();
    const formatDigits = useDisplayFormatDigits();
    const { formatMonthAndDay } = useFormatDate();

    const title = row.title ?? t`Other`;

    if (isDefined(row.limit)) {
        const tone = row.amount > row.limit ? 'destructive' : 'positive';

        return (
            <View>
                <BudgetNamedProgressRowHeader name={title} amount={row.amount} limit={row.limit} currencySymbol={symbol} />
                <BudgetLimitBar spent={row.amount} limit={row.limit} tone={tone} />
            </View>
        );
    }

    return (
        <View className="flex-row items-baseline justify-between gap-x-md">
            <Text numberOfLines={1} className="flex-1 text-sm font-medium text-primary">
                {title}
            </Text>
            {isDefined(row.dueDate) ? (
                <Text className="text-sm text-secondary-foreground">{formatMonthAndDay(row.dueDate)}</Text>
            ) : null}
            <ProtectedText className="text-sm font-semibold tabular-nums text-primary">
                {formatDigits(convertFromMicroUnits(row.amount), symbol)}
            </ProtectedText>
        </View>
    );
};
