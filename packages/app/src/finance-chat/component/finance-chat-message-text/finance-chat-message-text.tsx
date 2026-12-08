import { PROTECTED_CAPTION_PLACEHOLDER } from '../../../@generic/constant/protected-caption-placeholder.constant';
import { useIsAmountProtected } from '../../../@generic/hook/use-is-amount-protected.hook';
import { FinanceChatBubbleText } from '../finance-chat-bubble-text/finance-chat-bubble-text';
import { FinanceChatStatusText } from '../finance-chat-status-text/finance-chat-status-text';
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

    if (currentMessage.isStatus) {
        return <FinanceChatStatusText text={currentMessage.text} />;
    }

    const text = isProtected && currentMessage.isAmountText ? PROTECTED_CAPTION_PLACEHOLDER : currentMessage.text;

    return <FinanceChatBubbleText text={text} position={textProps.position} />;
};
