import { convertFromMicroUnits } from '@budgie/contracts';
import { useLingui } from '@lingui/react/macro';
import { parseISO } from 'date-fns/parseISO';
import { useState } from 'react';
import { Text, View } from 'react-native';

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

import type { FinanceChatToolEnum, FinanceChatVisual } from '@budgie/finance-chat';

interface Props {
    readonly tool: FinanceChatToolEnum;
    readonly visual: FinanceChatVisual;
}

const MAX_ROWS = 12;

export const FinanceChatTable = ({ tool, visual }: Props) => {
    const { t } = useLingui();
    const [isExpanded, setIsExpanded] = useState(false);
    const isStacked = useIsLargeTextSize();
    const formatDigits = useDisplayFormatDigits(DEFAULT_DECIMAL_PLACES);
    const { formatFullMonthAndYear, formatMonthAndDayAndOptionalYear } = useFormatDate();
    const { headers, rows } = buildFinanceChatTable(tool, visual, {
        translate: t,
        formatAmount: (microUnits, symbol) => formatDigits(convertFromMicroUnits(microUnits), symbol),
        formatMonth: month => formatFullMonthAndYear(parseISO(month)),
        formatDate: formatMonthAndDayAndOptionalYear
    });
    const visibleRows = isExpanded ? rows : rows.slice(0, MAX_ROWS);

    const handleToggle = () => void setIsExpanded(current => !current);

    return (
        <View className="mt-[12px] gap-y-md" testID={FinanceChatSelector.Table}>
            {isStacked ? null : (
                <View
                    accessibilityElementsHidden
                    importantForAccessibility="no-hide-descendants"
                    className="flex-row items-baseline gap-x-md border-b-hairline border-surface-separator pb-sm"
                >
                    {headers.map((header, index) => (
                        <Text
                            key={header}
                            className={cn('text-secondary-foreground text-[13px]', index === 0 ? 'flex-[1.5]' : 'flex-1 text-right')}
                            maxFontSizeMultiplier={FINANCE_CHAT_MAX_FONT_SIZE_MULTIPLIER}
                            adjustsFontSizeToFit
                            minimumFontScale={0.7}
                            numberOfLines={1}
                        >
                            {header}
                        </Text>
                    ))}
                </View>
            )}
            {visibleRows.map((row, index) => (
                <FinanceChatTableRow key={`${index}-${row.title}`} headers={headers} row={row} />
            ))}
            <FinanceChatRowsToggle hiddenCount={rows.length - MAX_ROWS} isExpanded={isExpanded} onToggle={handleToggle} />
        </View>
    );
};
