import { useLingui } from '@lingui/react/macro';
import { Text, View } from 'react-native';

import { isDefined } from '@rnw-community/shared';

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

export const FinanceChatTableRow = ({ headers, mutedHeader, nameClassName, row }: Props) => {
    const { t } = useLingui();
    const isStacked = useIsLargeTextSize();
    const rowClassName = isStacked ? 'gap-y-xs' : 'flex-row items-baseline gap-x-md';
    const titleClassName = cn('text-sm font-medium text-primary', !isStacked && nameClassName);
    const cells = row.values.map((value, index) => {
        const header = headers[index + 1] ?? '';
        const amount = value.replace(LEADING_MINUS, '');
        const spokenValue = amount === value ? value : t`minus ${amount}`;

        return {
            header,
            value,
            label: isStacked && row.values.length > 1 ? header : null,
            valueClassName: header === mutedHeader ? 'text-secondary-foreground' : 'font-semibold text-primary',
            spoken: `${header} ${spokenValue}`
        };
    });
    const accessibilityLabel = [row.title, ...cells.map(cell => cell.spoken), row.overLimit].filter(isDefined).join(', ');

    return (
        <View accessible accessibilityLabel={accessibilityLabel} className="gap-y-xs">
            <View className={rowClassName}>
                <Text className={titleClassName} maxFontSizeMultiplier={FINANCE_CHAT_MAX_FONT_SIZE_MULTIPLIER}>
                    {row.title}
                </Text>
                {cells.map(({ header, label, value, valueClassName }) => (
                    <FinanceChatTableCell key={header} label={label} value={value} valueClassName={valueClassName} />
                ))}
            </View>
            {isDefined(row.overLimit) ? (
                <ProtectedText
                    className={cn('text-[13px] tabular-nums', BUDGET_PACE_TEXT_CLASS_NAME.destructive)}
                    maxFontSizeMultiplier={FINANCE_CHAT_MAX_FONT_SIZE_MULTIPLIER}
                >
                    {row.overLimit}
                </ProtectedText>
            ) : null}
        </View>
    );
};
