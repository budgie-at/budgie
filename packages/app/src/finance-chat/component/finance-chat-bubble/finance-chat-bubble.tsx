import { Bubble } from 'react-native-gifted-chat';
import { useResolveClassNames } from 'uniwind';

import type { FinanceGiftedMessageInterface } from '../../interface/finance-gifted-message.interface';
import type { BubbleProps } from 'react-native-gifted-chat';

interface Props {
    readonly bubbleProps: BubbleProps<FinanceGiftedMessageInterface>;
}

const ASSISTANT_WRAPPER_CLASSNAME = 'rounded-[18px] bg-surface-disc px-[14px] py-[10px]';
const USER_WRAPPER_CLASSNAME = 'rounded-[18px] bg-primary px-[14px] py-[10px]';
const BOTTOM_CONTAINER_CLASSNAME = 'px-0 pb-0';

export const FinanceChatBubble = ({ bubbleProps }: Props) => {
    const assistantWrapperStyle = useResolveClassNames(ASSISTANT_WRAPPER_CLASSNAME);
    const userWrapperStyle = useResolveClassNames(USER_WRAPPER_CLASSNAME);
    const bottomContainerStyle = useResolveClassNames(BOTTOM_CONTAINER_CLASSNAME);
    const wrapperStyle = { left: assistantWrapperStyle, right: userWrapperStyle };
    const bottomStyle = { left: bottomContainerStyle, right: bottomContainerStyle };
    const touchableProps = { testID: bubbleProps.currentMessage.testID, accessible: false };

    return <Bubble {...bubbleProps} wrapperStyle={wrapperStyle} bottomContainerStyle={bottomStyle} touchableProps={touchableProps} />;
};
