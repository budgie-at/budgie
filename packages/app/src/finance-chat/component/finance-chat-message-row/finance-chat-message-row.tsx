import { Message } from 'react-native-gifted-chat';
import { useResolveClassNames } from 'uniwind';

import type { FinanceGiftedMessageInterface } from '../../interface/finance-gifted-message.interface';
import type { MessageProps } from 'react-native-gifted-chat';

interface Props {
    readonly messageProps: MessageProps<FinanceGiftedMessageInterface>;
}

const ASSISTANT_CONTAINER_CLASSNAME = 'mb-[24px] max-w-full';
const PARTIAL_ANSWER_CONTAINER_CLASSNAME = 'mb-[8px] max-w-full';
const USER_CONTAINER_CLASSNAME = 'mb-[10px] max-w-[85%]';
const GUTTER_CLASSNAME = 'pl-5xl';

export const FinanceChatMessageRow = ({ messageProps }: Props) => {
    const assistantContainerStyle = useResolveClassNames(ASSISTANT_CONTAINER_CLASSNAME);
    const partialAnswerContainerStyle = useResolveClassNames(PARTIAL_ANSWER_CONTAINER_CLASSNAME);
    const userContainerStyle = useResolveClassNames(USER_CONTAINER_CLASSNAME);
    const { paddingLeft: gutter } = useResolveClassNames(GUTTER_CLASSNAME);
    const gutterStyle = { marginLeft: gutter, marginRight: gutter };
    const leftContainerStyle = messageProps.currentMessage.isPartial ? partialAnswerContainerStyle : assistantContainerStyle;
    const containerStyle = { left: [leftContainerStyle, gutterStyle], right: [userContainerStyle, gutterStyle] };

    return <Message {...messageProps} containerStyle={containerStyle} />;
};
