import { Text, View } from 'react-native';

import { ProtectedText } from '../../../@generic/component/protected-text/protected-text';
import { useIsLargeTextSize } from '../../../@generic/hook/use-is-large-text-size.hook';
import { FINANCE_CHAT_MAX_FONT_SIZE_MULTIPLIER } from '../../constant/finance-chat-max-font-size-multiplier.constant';

interface Props {
    readonly header: string;
    readonly value: string;
}

export const FinanceChatTableCell = ({ header, value }: Props) => {
    const isStacked = useIsLargeTextSize();
    const cellClassName = isStacked ? 'flex-row items-baseline justify-between gap-x-md' : 'flex-1';

    return (
        <View className={cellClassName}>
            {isStacked ? (
                <Text className="text-sm text-secondary-foreground" maxFontSizeMultiplier={FINANCE_CHAT_MAX_FONT_SIZE_MULTIPLIER}>
                    {header}
                </Text>
            ) : null}
            <ProtectedText
                className="shrink text-right text-sm font-semibold tabular-nums text-primary"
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
