import { useMemo } from 'react';
import { useResolveClassNames } from 'uniwind';

import { FinanceChatStylesContext } from '../../context/finance-chat-styles.context';

import type { FinanceChatStylesInterface } from '../../interface/finance-chat-styles.interface';
import type { ReactNode } from 'react';

interface Props {
    readonly children: ReactNode;
}

const MESSAGE_ASSISTANT_CLASSNAME = 'mb-[24px] max-w-full';
const MESSAGE_PARTIAL_CLASSNAME = 'mb-[8px] max-w-full';
const MESSAGE_USER_CLASSNAME = 'mb-[10px] max-w-[85%]';
const MESSAGE_GUTTER_CLASSNAME = 'pl-5xl';
const BUBBLE_ASSISTANT_CONTAINER_CLASSNAME = 'flex-1';
const BUBBLE_ASSISTANT_WRAPPER_CLASSNAME = 'rounded-none bg-transparent px-0 py-0';
const BUBBLE_USER_WRAPPER_CLASSNAME = 'rounded-[18px] bg-surface-disc px-[14px] py-[10px]';
const BUBBLE_BOTTOM_CONTAINER_CLASSNAME = 'px-0 pb-0';
const EMPTY_STYLE = {};

export const FinanceChatStylesProvider = ({ children }: Props) => {
    const assistantMessageStyle = useResolveClassNames(MESSAGE_ASSISTANT_CLASSNAME);
    const partialMessageStyle = useResolveClassNames(MESSAGE_PARTIAL_CLASSNAME);
    const userMessageStyle = useResolveClassNames(MESSAGE_USER_CLASSNAME);
    const { paddingLeft: gutter } = useResolveClassNames(MESSAGE_GUTTER_CLASSNAME);
    const assistantBubbleContainerStyle = useResolveClassNames(BUBBLE_ASSISTANT_CONTAINER_CLASSNAME);
    const assistantBubbleWrapperStyle = useResolveClassNames(BUBBLE_ASSISTANT_WRAPPER_CLASSNAME);
    const userBubbleWrapperStyle = useResolveClassNames(BUBBLE_USER_WRAPPER_CLASSNAME);
    const bubbleBottomContainerStyle = useResolveClassNames(BUBBLE_BOTTOM_CONTAINER_CLASSNAME);

    const styles = useMemo<FinanceChatStylesInterface>(() => {
        const gutterStyle = { marginLeft: gutter, marginRight: gutter };

        return {
            message: {
                assistant: { left: [assistantMessageStyle, gutterStyle], right: [userMessageStyle, gutterStyle] },
                partial: { left: [partialMessageStyle, gutterStyle], right: [userMessageStyle, gutterStyle] }
            },
            bubble: {
                container: { left: assistantBubbleContainerStyle, right: EMPTY_STYLE },
                wrapper: { left: assistantBubbleWrapperStyle, right: userBubbleWrapperStyle },
                bottom: { left: bubbleBottomContainerStyle, right: bubbleBottomContainerStyle }
            }
        };
    }, [
        assistantMessageStyle,
        partialMessageStyle,
        userMessageStyle,
        gutter,
        assistantBubbleContainerStyle,
        assistantBubbleWrapperStyle,
        userBubbleWrapperStyle,
        bubbleBottomContainerStyle
    ]);

    return <FinanceChatStylesContext value={styles}>{children}</FinanceChatStylesContext>;
};
