import type { FinanceGiftedMessageInterface } from './finance-gifted-message.interface';
import type { BubbleProps, MessageProps, SystemMessageProps } from 'react-native-gifted-chat';

type MessageContainerStyle = NonNullable<MessageProps<FinanceGiftedMessageInterface>['containerStyle']>;
type BubbleContainerStyle = NonNullable<BubbleProps<FinanceGiftedMessageInterface>['containerStyle']>;
type BubbleWrapperStyle = NonNullable<BubbleProps<FinanceGiftedMessageInterface>['wrapperStyle']>;
type BubbleBottomContainerStyle = NonNullable<BubbleProps<FinanceGiftedMessageInterface>['bottomContainerStyle']>;
type SystemMessageContainerStyle = NonNullable<SystemMessageProps<FinanceGiftedMessageInterface>['containerStyle']>;

export interface FinanceChatStylesInterface {
    readonly message: {
        readonly assistant: MessageContainerStyle;
        readonly partial: MessageContainerStyle;
    };
    readonly bubble: {
        readonly container: BubbleContainerStyle;
        readonly wrapper: BubbleWrapperStyle;
        readonly bottom: BubbleBottomContainerStyle;
    };
    readonly systemMessageContainer: SystemMessageContainerStyle;
}
