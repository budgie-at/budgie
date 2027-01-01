import { FinanceChatToolEnum } from '@budgie/finance-chat';
import { Trans } from '@lingui/react/macro';
import { Text, View } from 'react-native';

import { isPositiveNumber } from '@rnw-community/shared';

import { FINANCE_CHAT_MAX_FONT_SIZE_MULTIPLIER } from '../../constant/finance-chat-max-font-size-multiplier.constant';
import { FinanceChatSelector } from '../../selector/finance-chat.selector';
import { FinanceChatAmountRow } from '../finance-chat-amount-row/finance-chat-amount-row';

import type { FinanceChatVisualAmountInterface } from '@budgie/finance-chat';

interface Props {
    readonly rows: readonly FinanceChatVisualAmountInterface[];
    readonly symbol: string;
    readonly tool: FinanceChatToolEnum;
}

const MAX_ROWS = 6;

export const FinanceChatAmounts = ({ rows, symbol, tool }: Props) => {
    const hiddenCount = rows.length - MAX_ROWS;

    return (
        <View className="mt-[12px] gap-y-md" testID={FinanceChatSelector.Amounts(tool)}>
            {tool === FinanceChatToolEnum.RECURRING_CHARGES ? (
                <Text className="text-secondary-foreground text-[13px]" maxFontSizeMultiplier={FINANCE_CHAT_MAX_FONT_SIZE_MULTIPLIER}>
                    <Trans>Expected in the next 14 days</Trans>
                </Text>
            ) : null}
            {rows.slice(0, MAX_ROWS).map((row, index) => (
                <FinanceChatAmountRow key={`${index}-${row.title}`} row={row} symbol={symbol} />
            ))}
            {isPositiveNumber(hiddenCount) ? (
                <Text className="text-secondary-foreground text-[13px]" maxFontSizeMultiplier={FINANCE_CHAT_MAX_FONT_SIZE_MULTIPLIER}>
                    <Trans>and {hiddenCount} more</Trans>
                </Text>
            ) : null}
        </View>
    );
};
