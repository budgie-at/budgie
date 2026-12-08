import { Bubble } from 'react-native-gifted-chat';
import { useResolveClassNames } from 'uniwind';

import type { FinanceGiftedMessageInterface } from '../../interface/finance-gifted-message.interface';
import type { BubbleProps } from 'react-native-gifted-chat';

interface Props {
    readonly bubbleProps: BubbleProps<FinanceGiftedMessageInterface>;
}

const ASSISTANT_CONTAINER_CLASSNAME = 'flex-1';
const ASSISTANT_WRAPPER_CLASSNAME = 'rounded-none bg-transparent px-0 py-0';
const USER_WRAPPER_CLASSNAME = 'rounded-[18px] bg-surface-disc px-[14px] py-[10px]';
const BOTTOM_CONTAINER_CLASSNAME = 'px-0 pb-0';

export const FinanceChatBubble = ({ bubbleProps }: Props) => {
    const assistantContainerStyle = useResolveClassNames(ASSISTANT_CONTAINER_CLASSNAME);
    const assistantWrapperStyle = useResolveClassNames(ASSISTANT_WRAPPER_CLASSNAME);
    const userWrapperStyle = useResolveClassNames(USER_WRAPPER_CLASSNAME);
    const bottomContainerStyle = useResolveClassNames(BOTTOM_CONTAINER_CLASSNAME);
    const containerStyle = { left: assistantContainerStyle, right: {} };
    const wrapperStyle = { left: assistantWrapperStyle, right: userWrapperStyle };
    const bottomStyle = { left: bottomContainerStyle, right: bottomContainerStyle };
    const touchableProps = { testID: bubbleProps.currentMessage.testID, accessible: false };

    return (
        <Bubble
            {...bubbleProps}
            containerStyle={containerStyle}
            wrapperStyle={wrapperStyle}
            bottomContainerStyle={bottomStyle}
            touchableProps={touchableProps}
        />
    );
};
