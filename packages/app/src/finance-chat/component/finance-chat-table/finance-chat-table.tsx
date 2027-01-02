import { convertFromMicroUnits } from '@budgie/contracts';
import { useLingui } from '@lingui/react/macro';
import { parseISO } from 'date-fns/parseISO';
import { useState } from 'react';
import { Text, View } from 'react-native';

import { isDefined, isPositiveNumber } from '@rnw-community/shared';

import { useIsLargeTextSize } from '../../../@generic/hook/use-is-large-text-size.hook';
import { cn } from '../../../@generic/utils/cn.util';
import { DEFAULT_DECIMAL_PLACES } from '../../../i18n/constant/default-decimal-places.constant';
import { useDisplayFormatDigits } from '../../../i18n/hook/use-display-format-digits.hook';
import { useFormatDate } from '../../../i18n/hook/use-format-date.hook';
import { FINANCE_CHAT_MAX_FONT_SIZE_MULTIPLIER } from '../../constant/finance-chat-max-font-size-multiplier.constant';
import { FinanceChatSelector } from '../../selector/finance-chat.selector';
import { buildFinanceChatTable } from '../../utils/build-finance-chat-table.util';
import { FinanceChatRowsToggle } from '../finance-chat-rows-toggle/finance-chat-rows-toggle';
import { FinanceChatTableRow } from '../finance-chat-table-row/finance-chat-table-row';

import type { FinanceChatSourceInterface, FinanceChatVisual } from '@budgie/finance-chat';

interface Props {
    readonly source: Pick<FinanceChatSourceInterface, 'tool' | 'resolvedNames' | 'spendingScope'>;
    readonly visual: FinanceChatVisual;
}

const MAX_ROWS = 12;
const SEPARATOR_CLASSNAME = 'border-t-hairline border-surface-separator pt-md';
const HEADER_BASE_CLASSNAME = 'text-secondary-foreground text-[13px]';
const HEADER_VALUE_CLASSNAME = 'flex-1 text-right';

export const FinanceChatTable = ({ source, visual }: Props) => {
    const { t } = useLingui();
    const [isExpanded, setIsExpanded] = useState(false);
    const isStacked = useIsLargeTextSize();
    const formatDigits = useDisplayFormatDigits(DEFAULT_DECIMAL_PLACES);
    const { formatFullMonthAndYear, formatMonthAndDayAndOptionalYear } = useFormatDate();
    const { headers, mutedHeader, overall, rows, total, collapsedTotal } = buildFinanceChatTable(source, visual, {
        translate: t,
        formatAmount: (microUnits, symbol) => formatDigits(convertFromMicroUnits(microUnits), symbol),
        formatMonth: month => formatFullMonthAndYear(parseISO(month)),
        formatDate: formatMonthAndDayAndOptionalYear
    });
    const overallRows = [overall].filter(isDefined);
    const visibleRows = [...overallRows, ...(isExpanded ? rows : rows.slice(0, MAX_ROWS))];
    const hiddenCount = rows.length - MAX_ROWS;
    const visibleTotal = !isExpanded && isPositiveNumber(hiddenCount) ? collapsedTotal : total;
    const nameClassName = headers.length > 2 ? 'flex-[1.5]' : 'flex-[2]';
    const rowProps = { headers, mutedHeader, nameClassName };

    const handleToggle = () => void setIsExpanded(current => !current);

    return (
        <View className="mt-[12px] gap-y-md" testID={FinanceChatSelector.Table}>
            {isStacked ? null : (
                <View
                    accessibilityElementsHidden
                    importantForAccessibility="no-hide-descendants"
                    className="flex-row items-baseline gap-x-md border-b-hairline border-surface-separator pb-sm"
                >
                    {headers.map((header, index) => {
                        const headerClassName = cn(HEADER_BASE_CLASSNAME, index === 0 ? nameClassName : HEADER_VALUE_CLASSNAME);

                        return (
                            <Text
                                key={header}
                                className={headerClassName}
                                maxFontSizeMultiplier={FINANCE_CHAT_MAX_FONT_SIZE_MULTIPLIER}
                                adjustsFontSizeToFit
                                minimumFontScale={0.7}
                                numberOfLines={1}
                            >
                                {header}
                            </Text>
                        );
                    })}
                </View>
            )}
            {visibleRows.map((row, index) => {
                const isSeparated = index > 0 && (isStacked || index === overallRows.length);

                return (
                    <View key={`${index}-${row.title}`} className={cn(isSeparated && SEPARATOR_CLASSNAME)}>
                        <FinanceChatTableRow {...rowProps} row={row} />
                    </View>
                );
            })}
            <FinanceChatRowsToggle hiddenCount={hiddenCount} isExpanded={isExpanded} onToggle={handleToggle} />
            {isDefined(visibleTotal) ? (
                <View className={SEPARATOR_CLASSNAME}>
                    <FinanceChatTableRow {...rowProps} row={visibleTotal} />
                </View>
            ) : null}
        </View>
    );
};
