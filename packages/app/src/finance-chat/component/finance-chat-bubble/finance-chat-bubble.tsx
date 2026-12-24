import { Bubble } from 'react-native-gifted-chat';

import { useFinanceChatStyles } from '../../context/finance-chat-styles.context';

import type { FinanceGiftedMessageInterface } from '../../interface/finance-gifted-message.interface';
import type { BubbleProps } from 'react-native-gifted-chat';

interface Props {
    readonly bubbleProps: BubbleProps<FinanceGiftedMessageInterface>;
}

export const FinanceChatBubble = ({ bubbleProps }: Props) => {
    const { bubble } = useFinanceChatStyles();
    const touchableProps = { testID: bubbleProps.currentMessage.testID, accessible: false };

    return (
        <Bubble
            {...bubbleProps}
            containerStyle={bubble.container}
            wrapperStyle={bubble.wrapper}
            bottomContainerStyle={bubble.bottom}
            touchableProps={touchableProps}
        />
    );
};
