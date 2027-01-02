import { Text, View } from 'react-native';

import { isDefined } from '@rnw-community/shared';

import { ProtectedText } from '../../../@generic/component/protected-text/protected-text';
import { useIsLargeTextSize } from '../../../@generic/hook/use-is-large-text-size.hook';
import { cn } from '../../../@generic/utils/cn.util';
import { FINANCE_CHAT_MAX_FONT_SIZE_MULTIPLIER } from '../../constant/finance-chat-max-font-size-multiplier.constant';

interface Props {
    readonly label: string | null;
    readonly value: string;
    readonly valueClassName: string;
}

export const FinanceChatTableCell = ({ label, value, valueClassName }: Props) => {
    const isStacked = useIsLargeTextSize();
    const stackedClassName = isDefined(label) ? 'flex-row items-baseline justify-between gap-x-md' : 'ml-auto max-w-full';
    const cellClassName = isStacked ? stackedClassName : 'flex-1';

    return (
        <View className={cellClassName}>
            {isDefined(label) ? (
                <Text className="text-sm text-secondary-foreground" maxFontSizeMultiplier={FINANCE_CHAT_MAX_FONT_SIZE_MULTIPLIER}>
                    {label}
                </Text>
            ) : null}
            <ProtectedText
                className={cn('shrink text-right text-sm tabular-nums', isStacked && 'ml-auto', valueClassName)}
                maxFontSizeMultiplier={FINANCE_CHAT_MAX_FONT_SIZE_MULTIPLIER}
                adjustsFontSizeToFit
                minimumFontScale={0.6}
                numberOfLines={1}
            >
                {value}
            </ProtectedText>
        </View>
    );
};
