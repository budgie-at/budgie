import { FinanceChatToolEnum } from '@budgie/finance-chat';
import { plural } from '@lingui/core/macro';
import { Trans, useLingui } from '@lingui/react/macro';
import { useState } from 'react';
import { Text, View } from 'react-native';

import { isDefined, isPositiveNumber } from '@rnw-community/shared';

import { Button } from '../../../@generic/component/button/button';
import { useIsLargeTextSize } from '../../../@generic/hook/use-is-large-text-size.hook';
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
const LARGE_TEXT_MAX_ROWS = 2;

export const FinanceChatAmounts = ({ rows, symbol, tool }: Props) => {
    const { t } = useLingui();
    const [isExpanded, setIsExpanded] = useState(false);
    const isLargeText = useIsLargeTextSize();
    const total = tool === FinanceChatToolEnum.BUDGET_STATUS && rows.length > 1 ? { ...rows[0], title: t`Spent so far` } : null;
    const firstItem = isDefined(total) ? 1 : 0;
    const collapsedEnd = isLargeText ? LARGE_TEXT_MAX_ROWS : firstItem + MAX_ROWS;
    const hiddenCount = rows.length - collapsedEnd;
    const visibleItems = rows.slice(firstItem, isExpanded ? rows.length : collapsedEnd);
    const toggleLabel = isExpanded ? t`Show less` : t({ message: plural(hiddenCount, { one: 'Show # more', other: 'Show # more' }) });
    const toggleTestID = isExpanded ? FinanceChatSelector.ShowLess : FinanceChatSelector.ShowMore;
    const accessibilityState = { expanded: isExpanded };
    const handleToggle = () => void setIsExpanded(current => !current);

    return (
        <View className="mt-[12px] gap-y-md" testID={FinanceChatSelector.Amounts(tool)}>
            {tool === FinanceChatToolEnum.RECURRING_CHARGES ? (
                <Text className="text-secondary-foreground text-[13px]" maxFontSizeMultiplier={FINANCE_CHAT_MAX_FONT_SIZE_MULTIPLIER}>
                    <Trans>Expected in the next 14 days</Trans>
                </Text>
            ) : null}
            {isDefined(total) ? (
                <>
                    <FinanceChatAmountRow row={total} symbol={symbol} index={0} />
                    <Text className="text-secondary-foreground text-[13px]" maxFontSizeMultiplier={FINANCE_CHAT_MAX_FONT_SIZE_MULTIPLIER}>
                        <Trans>Categories with limits</Trans>
                    </Text>
                </>
            ) : null}
            {visibleItems.map((row, index) => {
                const rowIndex = index + 1;

                return <FinanceChatAmountRow key={`${rowIndex}-${row.title}`} row={row} symbol={symbol} index={rowIndex} />;
            })}
            {isPositiveNumber(hiddenCount) ? (
                <Button
                    variant="default"
                    className="min-h-[44px] border-0 bg-transparent py-md"
                    content={toggleLabel}
                    maxFontSizeMultiplier={FINANCE_CHAT_MAX_FONT_SIZE_MULTIPLIER}
                    accessibilityState={accessibilityState}
                    testID={toggleTestID}
                    onPress={handleToggle}
                />
            ) : null}
        </View>
    );
};
