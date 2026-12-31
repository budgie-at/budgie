import { Text, View } from 'react-native';

import { isDefined } from '@rnw-community/shared';

import { useProtectedInstrumentAmountLabel } from '../../hook/use-protected-instrument-amount-label.hook';
import { useGetTransactionByIdQuery } from '../../query/use-get-transaction-by-id.query';
import { formatTransactionInfoAmount } from '../../utils/format-transaction-info-amount.util';
import { getTransactionDisplayTitle } from '../../utils/get-transaction-display-title.util';

interface Props {
    readonly transactionId: number;
    readonly label: string;
}

export const TransactionPickerContext = ({ transactionId, label }: Props) => {
    const { transaction } = useGetTransactionByIdQuery(transactionId);
    const formatAmount = useProtectedInstrumentAmountLabel();

    if (!isDefined(transaction)) {
        return null;
    }

    const amountLabel = `${label} · ${formatTransactionInfoAmount(transaction, formatAmount)}`;

    return (
        <View className="items-center gap-y-xs pb-xl">
            <Text
                dynamicTypeRamp="footnote"
                maxFontSizeMultiplier={1.3}
                accessibilityRole="header"
                className="text-center text-[13px] tabular-nums text-secondary-foreground"
            >
                {amountLabel}
            </Text>
            <Text dynamicTypeRamp="caption1" maxFontSizeMultiplier={1.3} className="text-center text-[13px] font-semibold text-primary">
                {getTransactionDisplayTitle(transaction)}
            </Text>
        </View>
    );
};
