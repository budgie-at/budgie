import { convertFromMicroUnits } from '@budgie/contracts';
import { useLingui } from '@lingui/react/macro';
import { Text, View } from 'react-native';

import { isDefined } from '@rnw-community/shared';

import { ProtectedText } from '../../../@generic/component/protected-text/protected-text';
import { useIsLargeTextSize } from '../../../@generic/hook/use-is-large-text-size.hook';
import { BudgetLimitBar } from '../../../budget/components/budget-limit-bar/budget-limit-bar';
import { BudgetLimitRow } from '../../../budget/components/budget-limit-row/budget-limit-row';
import { useDisplayFormatDigits } from '../../../i18n/hook/use-display-format-digits.hook';
import { useFormatDate } from '../../../i18n/hook/use-format-date.hook';
import { FINANCE_CHAT_MAX_FONT_SIZE_MULTIPLIER } from '../../constant/finance-chat-max-font-size-multiplier.constant';
import { FinanceChatSelector } from '../../selector/finance-chat.selector';

import type { FinanceChatVisualAmountInterface } from '@budgie/finance-chat';

interface Props {
    readonly row: FinanceChatVisualAmountInterface;
    readonly symbol: string;
    readonly index: number;
}

export const FinanceChatAmountRow = ({ row, symbol, index }: Props) => {
    const { t } = useLingui();
    const formatDigits = useDisplayFormatDigits();
    const { formatMonthAndDay } = useFormatDate();
    const isStacked = useIsLargeTextSize();

    const title = row.title ?? t`Other`;

    if (isDefined(row.limit)) {
        const tone = row.amount > row.limit ? 'destructive' : 'positive';

        return (
            <BudgetLimitRow
                title={title}
                carriedAmount={0}
                spent={row.amount}
                limit={row.limit}
                currencySymbol={symbol}
                spentTestID={FinanceChatSelector.BudgetSpent(index)}
            >
                <BudgetLimitBar spent={row.amount} limit={row.limit} tone={tone} />
            </BudgetLimitRow>
        );
    }

    const layout = isStacked ? 'gap-y-xs' : 'flex-row items-baseline justify-between gap-x-md';
    const titleClassName = isStacked ? 'text-sm font-medium text-primary' : 'flex-1 text-sm font-medium text-primary';

    return (
        <View className={layout}>
            <Text numberOfLines={2} className={titleClassName} maxFontSizeMultiplier={FINANCE_CHAT_MAX_FONT_SIZE_MULTIPLIER}>
                {title}
            </Text>
            <View className="max-w-full shrink flex-row items-baseline justify-between gap-x-md">
                {isDefined(row.dueDate) ? (
                    <Text
                        className="text-sm text-secondary-foreground tabular-nums"
                        maxFontSizeMultiplier={FINANCE_CHAT_MAX_FONT_SIZE_MULTIPLIER}
                    >
                        {formatMonthAndDay(row.dueDate)}
                    </Text>
                ) : null}
                <ProtectedText
                    className="ml-auto min-w-[88px] shrink text-right text-sm font-semibold tabular-nums text-primary"
                    maxFontSizeMultiplier={FINANCE_CHAT_MAX_FONT_SIZE_MULTIPLIER}
                    adjustsFontSizeToFit
                    minimumFontScale={0.6}
                    numberOfLines={1}
                >
                    {formatDigits(convertFromMicroUnits(row.amount), symbol)}
                </ProtectedText>
            </View>
        </View>
    );
};
