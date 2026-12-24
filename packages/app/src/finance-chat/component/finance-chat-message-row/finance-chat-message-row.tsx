import { Message } from 'react-native-gifted-chat';

import { useFinanceChatStyles } from '../../context/finance-chat-styles.context';

import type { FinanceGiftedMessageInterface } from '../../interface/finance-gifted-message.interface';
import type { MessageProps } from 'react-native-gifted-chat';

interface Props {
    readonly messageProps: MessageProps<FinanceGiftedMessageInterface>;
}

export const FinanceChatMessageRow = ({ messageProps }: Props) => {
    const { message } = useFinanceChatStyles();
    const containerStyle = messageProps.currentMessage.isPartial ? message.partial : message.assistant;

    return <Message {...messageProps} containerStyle={containerStyle} />;
};
