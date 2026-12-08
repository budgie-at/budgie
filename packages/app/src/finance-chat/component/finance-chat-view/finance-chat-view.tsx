import { financeChatMessagesAtom } from '@budgie/finance-chat';
import { useAtomValue } from '@effect/atom-react/Hooks';
import { ImpactFeedbackStyle } from 'expo-haptics';
import { useEffect, useRef } from 'react';
import { Keyboard, Platform, View } from 'react-native';
import { GiftedChat, disableMaintenanceNotice } from 'react-native-gifted-chat';
import { useUniwind } from 'uniwind';

import { isDefined, isPositiveNumber } from '@rnw-community/shared';

import { useReducedMotion } from '../../../@generic/hook/use-reduced-motion.hook';
import { useVibration } from '../../../@generic/hook/use-vibration.hook';
import { USER_CHAT_ACTOR } from '../../constant/finance-chat-actor.constant';
import { useFinanceChatGiftedMessages } from '../../hook/use-finance-chat-gifted-messages.hook';
import { useFinanceChatQuickReply } from '../../hook/use-finance-chat-quick-reply.hook';
import { FinanceChatSelector } from '../../selector/finance-chat.selector';
import { runFinanceChatConversation } from '../../utils/run-finance-chat-conversation.util';
import { FinanceChatBubbleCustomView } from '../finance-chat-bubble-custom-view/finance-chat-bubble-custom-view';
import { FinanceChatBubble } from '../finance-chat-bubble/finance-chat-bubble';
import { FinanceChatEmptyState } from '../finance-chat-empty-state/finance-chat-empty-state';
import { FinanceChatFooterContent } from '../finance-chat-footer-content/finance-chat-footer-content';
import { FinanceChatMessageRow } from '../finance-chat-message-row/finance-chat-message-row';
import { FinanceChatMessageText } from '../finance-chat-message-text/finance-chat-message-text';
import { FinanceChatQuickReplies } from '../finance-chat-quick-replies/finance-chat-quick-replies';
import { FinanceChatSystemMessage } from '../finance-chat-system-message/finance-chat-system-message';

import type { FinanceGiftedMessageInterface } from '../../interface/finance-gifted-message.interface';
import type { FlatList } from 'react-native-gesture-handler';
import type {
    BubbleProps,
    InputToolbarProps,
    MessageProps,
    MessageTextProps,
    QuickRepliesProps,
    SystemMessageProps
} from 'react-native-gifted-chat';
import type { ScrollEvent } from 'react-native-reanimated';

disableMaintenanceNotice();

const LIST_CONTENT_STYLE = { flexGrow: 1, paddingBottom: 26 } as const;
const INVERTED_EMPTY_STYLE =
    Platform.OS === 'android' ? ({ transform: [{ scale: -1 }] } as const) : ({ transform: [{ scaleY: -1 }] } as const);
const STREAMING_FOLLOW_SLACK = 24;
const LIST_PROPS = {
    testID: FinanceChatSelector.List,
    keyboardDismissMode: 'interactive',
    keyboardShouldPersistTaps: 'handled',
    showsVerticalScrollIndicator: false,
    contentContainerStyle: LIST_CONTENT_STYLE
} as const;

const renderMessage = (messageProps: MessageProps<FinanceGiftedMessageInterface>) => <FinanceChatMessageRow messageProps={messageProps} />;
const renderBubble = (bubbleProps: BubbleProps<FinanceGiftedMessageInterface>) => <FinanceChatBubble bubbleProps={bubbleProps} />;
const renderSystemMessage = (systemMessageProps: SystemMessageProps<FinanceGiftedMessageInterface>) => (
    <FinanceChatSystemMessage systemMessageProps={systemMessageProps} />
);
const renderMessageText = (textProps: MessageTextProps<FinanceGiftedMessageInterface>) => <FinanceChatMessageText textProps={textProps} />;
const renderQuickReplies = (quickRepliesProps: QuickRepliesProps<FinanceGiftedMessageInterface>) => (
    <FinanceChatQuickReplies quickRepliesProps={quickRepliesProps} />
);
const renderCustomView = (bubbleProps: BubbleProps<FinanceGiftedMessageInterface>) => (
    <FinanceChatBubbleCustomView message={bubbleProps.currentMessage} />
);
const renderInputToolbar = (toolbarProps: InputToolbarProps<FinanceGiftedMessageInterface>) => (
    <FinanceChatFooterContent toolbarProps={toolbarProps} />
);
const renderChatEmpty = () => (
    <View className="flex-1" style={INVERTED_EMPTY_STYLE}>
        <FinanceChatEmptyState />
    </View>
);

interface Props {
    readonly contentTopOffset: number;
}

export const FinanceChatView = ({ contentTopOffset }: Props) => {
    const { theme } = useUniwind();
    const giftedMessages = useFinanceChatGiftedMessages();
    const isReducedMotion = useReducedMotion();
    const handleQuickReply = useFinanceChatQuickReply();
    const [, hapticImpact] = useVibration();
    const messagesContainerRef = useRef<FlatList<FinanceGiftedMessageInterface>>(null);
    const latestMessageId = useAtomValue(financeChatMessagesAtom).at(-1)?.id;
    const scrollOffsetRef = useRef(0);
    const keyboardAvoidingViewProps = { keyboardVerticalOffset: contentTopOffset };

    useEffect(() => {
        if (isDefined(latestMessageId)) {
            messagesContainerRef.current?.scrollToOffset({ offset: 0, animated: !isReducedMotion });
        }
    }, [latestMessageId, isReducedMotion]);

    const handleScroll = (event: ScrollEvent) => {
        scrollOffsetRef.current = event.contentOffset.y;
    };

    const handleContentSizeChange = () => {
        if (isPositiveNumber(scrollOffsetRef.current) && scrollOffsetRef.current <= STREAMING_FOLLOW_SLACK) {
            messagesContainerRef.current?.scrollToOffset({ offset: 0, animated: false });
        }
    };

    const listProps = { ...LIST_PROPS, onScroll: handleScroll, onContentSizeChange: handleContentSizeChange };

    const handleSend = ([message]: FinanceGiftedMessageInterface[]) => {
        if (isDefined(message)) {
            hapticImpact(ImpactFeedbackStyle.Light);
            Keyboard.dismiss();
            runFinanceChatConversation(service => service.ask(message.text));
        }
    };

    return (
        <GiftedChat<FinanceGiftedMessageInterface>
            messages={giftedMessages}
            user={USER_CHAT_ACTOR}
            colorScheme={theme}
            messagesContainerRef={messagesContainerRef}
            disableKeyboardProvider
            isAlignedTop
            isDayAnimationEnabled={false}
            isCustomViewBottom
            keyboardAvoidingViewProps={keyboardAvoidingViewProps}
            listProps={listProps}
            onQuickReply={handleQuickReply}
            onSend={handleSend}
            renderAvatar={null}
            renderMessage={renderMessage}
            renderBubble={renderBubble}
            renderSystemMessage={renderSystemMessage}
            renderMessageText={renderMessageText}
            renderQuickReplies={renderQuickReplies}
            renderCustomView={renderCustomView}
            renderChatEmpty={renderChatEmpty}
            renderInputToolbar={renderInputToolbar}
        />
    );
};
