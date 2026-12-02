import { MessageText } from 'react-native-gifted-chat';

import { PROTECTED_CAPTION_PLACEHOLDER } from '../../../@generic/constant/protected-caption-placeholder.constant';
import { useIsAmountProtected } from '../../../@generic/hook/use-is-amount-protected.hook';
import { FinanceChatStreamingText } from '../finance-chat-streaming-text/finance-chat-streaming-text';

import type { FinanceGiftedMessageInterface } from '../../interface/finance-gifted-message.interface';
import type { MessageTextProps } from 'react-native-gifted-chat';

interface Props {
    readonly textProps: MessageTextProps<FinanceGiftedMessageInterface>;
}

export const FinanceChatMessageText = ({ textProps }: Props) => {
    const isProtected = useIsAmountProtected();
    const { currentMessage } = textProps;

    if (currentMessage.isStreaming) {
        return <FinanceChatStreamingText textProps={textProps} />;
    }

    const text = isProtected && currentMessage.isAmountText ? PROTECTED_CAPTION_PLACEHOLDER : currentMessage.text;

    const visibleMessage = { ...currentMessage, text };

    return <MessageText {...textProps} currentMessage={visibleMessage} />;
};
