import { Message } from 'react-native-gifted-chat';

import { useFinanceChatStyles } from '../../context/finance-chat-styles.context';

import type { FinanceGiftedMessageInterface } from '../../interface/finance-gifted-message.interface';
import type { LayoutChangeEvent } from 'react-native';
import type { MessageProps } from 'react-native-gifted-chat';

interface Props {
    readonly messageProps: MessageProps<FinanceGiftedMessageInterface>;
    readonly onLayout: (messageId: FinanceGiftedMessageInterface['_id'], height: number) => void;
}

export const FinanceChatMessageRow = ({ messageProps, onLayout }: Props) => {
    const { message } = useFinanceChatStyles();
    const { _id: messageId, isPartial } = messageProps.currentMessage;
    const containerStyle = isPartial ? message.partial : message.assistant;

    const handleLayout = (event: LayoutChangeEvent) => void onLayout(messageId, event.nativeEvent.layout.height);

    return <Message {...messageProps} containerStyle={containerStyle} onMessageLayout={handleLayout} />;
};
