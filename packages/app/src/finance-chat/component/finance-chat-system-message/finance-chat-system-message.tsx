import { Text, View } from 'react-native';
import { SystemMessage } from 'react-native-gifted-chat';

import { FINANCE_CHAT_MAX_FONT_SIZE_MULTIPLIER } from '../../constant/finance-chat-max-font-size-multiplier.constant';
import { useFinanceChatStyles } from '../../context/finance-chat-styles.context';

import type { FinanceGiftedMessageInterface } from '../../interface/finance-gifted-message.interface';
import type { SystemMessageProps } from 'react-native-gifted-chat';

interface Props {
    readonly systemMessageProps: SystemMessageProps<FinanceGiftedMessageInterface>;
}

export const FinanceChatSystemMessage = ({ systemMessageProps }: Props) => {
    const { systemMessageContainer } = useFinanceChatStyles();
    const { currentMessage } = systemMessageProps;
    const textlessMessage = { ...currentMessage, text: '' };

    return (
        <View testID={currentMessage.testID}>
            <SystemMessage {...systemMessageProps} currentMessage={textlessMessage} containerStyle={systemMessageContainer}>
                <Text
                    className="mx-[10px] my-[5px] text-secondary-foreground text-center text-[13px] leading-[18px] font-normal"
                    maxFontSizeMultiplier={FINANCE_CHAT_MAX_FONT_SIZE_MULTIPLIER}
                >
                    {currentMessage.text}
                </Text>
            </SystemMessage>
        </View>
    );
};
