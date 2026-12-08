import { Text, View } from 'react-native';
import { SystemMessage } from 'react-native-gifted-chat';
import { useResolveClassNames } from 'uniwind';

import { FINANCE_CHAT_MAX_FONT_SIZE_MULTIPLIER } from '../../constant/finance-chat-max-font-size-multiplier.constant';

import type { FinanceGiftedMessageInterface } from '../../interface/finance-gifted-message.interface';
import type { SystemMessageProps } from 'react-native-gifted-chat';

interface Props {
    readonly systemMessageProps: SystemMessageProps<FinanceGiftedMessageInterface>;
}

const CONTAINER_CLASSNAME = 'max-w-full rounded-none border-0 bg-transparent px-0 py-0';

export const FinanceChatSystemMessage = ({ systemMessageProps }: Props) => {
    const containerStyle = useResolveClassNames(CONTAINER_CLASSNAME);
    const { currentMessage } = systemMessageProps;
    const textlessMessage = { ...currentMessage, text: '' };

    return (
        <View testID={currentMessage.testID}>
            <SystemMessage {...systemMessageProps} currentMessage={textlessMessage} containerStyle={containerStyle}>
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
