import { useLingui } from '@lingui/react/macro';
import { Text, View } from 'react-native';

import { useIsLargeTextSize } from '../../../@generic/hook/use-is-large-text-size.hook';
import { FINANCE_CHAT_MAX_FONT_SIZE_MULTIPLIER } from '../../constant/finance-chat-max-font-size-multiplier.constant';
import { FinanceChatTableCell } from '../finance-chat-table-cell/finance-chat-table-cell';

import type { FinanceChatTableRowInterface } from '../../interface/finance-chat-table-row.interface';

interface Props {
    readonly headers: readonly string[];
    readonly row: FinanceChatTableRowInterface;
}

const LEADING_MINUS = /^[-−]/u;

export const FinanceChatTableRow = ({ headers, row }: Props) => {
    const { t } = useLingui();
    const isStacked = useIsLargeTextSize();
    const rowClassName = isStacked ? 'gap-y-xs' : 'flex-row items-baseline gap-x-md';
    const titleClassName = isStacked ? 'text-sm font-medium text-primary' : 'flex-[1.5] text-sm font-medium text-primary';
    const cells = row.values.map((value, index) => {
        const header = headers[index + 1] ?? '';
        const amount = value.replace(LEADING_MINUS, '');
        const spokenValue = amount === value ? value : t`minus ${amount}`;

        return { header, value, spoken: `${header} ${spokenValue}` };
    });
    const accessibilityLabel = [row.title, ...cells.map(cell => cell.spoken)].join(', ');

    return (
        <View accessible accessibilityLabel={accessibilityLabel} className={rowClassName}>
            <Text className={titleClassName} maxFontSizeMultiplier={FINANCE_CHAT_MAX_FONT_SIZE_MULTIPLIER}>
                {row.title}
            </Text>
            {cells.map(({ header, value }) => (
                <FinanceChatTableCell key={header} header={header} value={value} />
            ))}
        </View>
    );
};
