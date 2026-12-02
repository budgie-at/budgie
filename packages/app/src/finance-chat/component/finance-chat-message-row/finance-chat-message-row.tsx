import { Message } from 'react-native-gifted-chat';
import { useResolveClassNames } from 'uniwind';

import type { FinanceGiftedMessageInterface } from '../../interface/finance-gifted-message.interface';
import type { MessageProps } from 'react-native-gifted-chat';

interface Props {
    readonly messageProps: MessageProps<FinanceGiftedMessageInterface>;
}

const ASSISTANT_CONTAINER_CLASSNAME = 'ml-5xl max-w-[92%]';
const USER_CONTAINER_CLASSNAME = 'mr-5xl max-w-[85%]';

export const FinanceChatMessageRow = ({ messageProps }: Props) => {
    const assistantContainerStyle = useResolveClassNames(ASSISTANT_CONTAINER_CLASSNAME);
    const userContainerStyle = useResolveClassNames(USER_CONTAINER_CLASSNAME);
    const containerStyle = { left: assistantContainerStyle, right: userContainerStyle };

    return <Message {...messageProps} containerStyle={containerStyle} />;
};
