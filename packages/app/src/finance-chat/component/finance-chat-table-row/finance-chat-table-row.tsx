import { useLingui } from '@lingui/react/macro';
import { Text, View } from 'react-native';

import { isDefined, isNotEmptyString } from '@rnw-community/shared';

import { ProtectedText } from '../../../@generic/component/protected-text/protected-text';
import { useIsLargeTextSize } from '../../../@generic/hook/use-is-large-text-size.hook';
import { cn } from '../../../@generic/utils/cn.util';
import { BUDGET_PACE_TEXT_CLASS_NAME } from '../../../budget/constant/budget-pace-text-class-name.constant';
import { FINANCE_CHAT_MAX_FONT_SIZE_MULTIPLIER } from '../../constant/finance-chat-max-font-size-multiplier.constant';
import { FinanceChatTableCell } from '../finance-chat-table-cell/finance-chat-table-cell';

import type { FinanceChatTableRowInterface } from '../../interface/finance-chat-table-row.interface';

interface Props {
    readonly headers: readonly string[];
    readonly mutedHeader: string | null;
    readonly nameClassName: string;
    readonly row: FinanceChatTableRowInterface;
}

const LEADING_MINUS = /^[-−]/u;
const TITLE_BASE_CLASSNAME = 'text-sm font-medium text-primary';
const INLINE_TITLE_CLASSNAME = 'min-w-0 shrink grow basis-1/2';

export const FinanceChatTableRow = ({ headers, mutedHeader, nameClassName, row }: Props) => {
    const { t } = useLingui();
    const isStacked = useIsLargeTextSize();
    const isInline = isStacked && row.values.filter(isNotEmptyString).length === 1;
    const cells = row.values.map((value, index) => {
        const header = headers[index + 1] ?? '';
        const amount = value.replace(LEADING_MINUS, '');
        const spokenValue = amount === value ? value : t`minus ${amount}`;

        return {
            header,
            value,
            label: isStacked && !isInline ? header : null,
            valueClassName: header === mutedHeader ? 'text-secondary-foreground' : 'font-semibold text-primary',
            spoken: `${header} ${spokenValue}`
        };
    });
    const filledCells = cells.filter(cell => isNotEmptyString(cell.value));
    const visibleCells = isStacked ? filledCells : cells;
    const stackedRowClassName = isInline ? 'flex-row flex-wrap items-baseline gap-x-md gap-y-xs' : 'gap-y-xs';
    const rowClassName = isStacked ? stackedRowClassName : 'flex-row items-baseline gap-x-md';
    const titleClassName = cn(TITLE_BASE_CLASSNAME, !isStacked && nameClassName, isInline && INLINE_TITLE_CLASSNAME);
    const accessibilityLabel = [row.title, ...filledCells.map(cell => cell.spoken), row.overLimit].filter(isDefined).join(', ');

    return (
        <View accessible accessibilityLabel={accessibilityLabel} className={cn(isDefined(row.overLimit) && 'pb-xs')}>
            <View className={rowClassName}>
                <Text className={titleClassName} maxFontSizeMultiplier={FINANCE_CHAT_MAX_FONT_SIZE_MULTIPLIER}>
                    {row.title}
                </Text>
                {visibleCells.map(({ header, label, value, valueClassName }) => (
                    <FinanceChatTableCell key={header} label={label} value={value} valueClassName={valueClassName} />
                ))}
            </View>
            {isDefined(row.overLimit) ? (
                <ProtectedText
                    className={cn('text-[13px] leading-[16px] tabular-nums', BUDGET_PACE_TEXT_CLASS_NAME.destructive)}
                    maxFontSizeMultiplier={FINANCE_CHAT_MAX_FONT_SIZE_MULTIPLIER}
                >
                    {row.overLimit}
                </ProtectedText>
            ) : null}
        </View>
    );
};
