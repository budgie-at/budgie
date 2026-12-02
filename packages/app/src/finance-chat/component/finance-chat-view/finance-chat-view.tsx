import { financeChatMessagesAtom } from '@budgie/finance-chat';
import { useAtomValue } from '@effect/atom-react/Hooks';
import { ImpactFeedbackStyle } from 'expo-haptics';
import { useEffect, useRef } from 'react';
import { Platform, View } from 'react-native';
import { GiftedChat, disableMaintenanceNotice } from 'react-native-gifted-chat';
import { useResolveClassNames, useUniwind } from 'uniwind';

import { isDefined } from '@rnw-community/shared';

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
import { FinanceChatSystemMessage } from '../finance-chat-system-message/finance-chat-system-message';

import type { FinanceGiftedMessageInterface } from '../../interface/finance-gifted-message.interface';
import type { FlatList } from 'react-native-gesture-handler';
import type { BubbleProps, InputToolbarProps, MessageProps, MessageTextProps, SystemMessageProps } from 'react-native-gifted-chat';

disableMaintenanceNotice();

const LIST_CONTENT_STYLE = { flexGrow: 1, paddingBottom: 10 } as const;
const INVERTED_EMPTY_STYLE =
    Platform.OS === 'android' ? ({ transform: [{ scale: -1 }] } as const) : ({ transform: [{ scaleY: -1 }] } as const);
const LIST_PROPS = {
    testID: FinanceChatSelector.List,
    keyboardDismissMode: 'interactive',
    keyboardShouldPersistTaps: 'handled',
    showsVerticalScrollIndicator: false,
    contentContainerStyle: LIST_CONTENT_STYLE
} as const;

const QUICK_REPLY_CLASSNAME = 'm-[4px] min-h-0 max-w-full rounded-full border-0 bg-surface-disc px-[14px] py-[10px]';
const QUICK_REPLY_TEXT_CLASSNAME = 'text-primary text-[15px]';
const QUICK_REPLY_CONTAINER_CLASSNAME = 'max-w-full pt-[4px]';

const renderMessage = (messageProps: MessageProps<FinanceGiftedMessageInterface>) => <FinanceChatMessageRow messageProps={messageProps} />;
const renderBubble = (bubbleProps: BubbleProps<FinanceGiftedMessageInterface>) => <FinanceChatBubble bubbleProps={bubbleProps} />;
const renderSystemMessage = (systemMessageProps: SystemMessageProps<FinanceGiftedMessageInterface>) => (
    <FinanceChatSystemMessage systemMessageProps={systemMessageProps} />
);
const renderMessageText = (textProps: MessageTextProps<FinanceGiftedMessageInterface>) => <FinanceChatMessageText textProps={textProps} />;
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
    const quickReplyStyle = useResolveClassNames(QUICK_REPLY_CLASSNAME);
    const quickReplyTextStyle = useResolveClassNames(QUICK_REPLY_TEXT_CLASSNAME);
    const quickReplyContainerStyle = useResolveClassNames(QUICK_REPLY_CONTAINER_CLASSNAME);
    const messagesContainerRef = useRef<FlatList<FinanceGiftedMessageInterface>>(null);
    const latestMessageId = useAtomValue(financeChatMessagesAtom).at(-1)?.id;
    const keyboardAvoidingViewProps = { keyboardVerticalOffset: contentTopOffset };

    useEffect(() => {
        if (isDefined(latestMessageId)) {
            messagesContainerRef.current?.scrollToOffset({ offset: 0, animated: !isReducedMotion });
        }
    }, [latestMessageId, isReducedMotion]);

    const handleSend = ([message]: FinanceGiftedMessageInterface[]) => {
        if (isDefined(message)) {
            hapticImpact(ImpactFeedbackStyle.Light);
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
            isAlignedTop="auto"
            isDayAnimationEnabled={false}
            isCustomViewBottom
            keyboardAvoidingViewProps={keyboardAvoidingViewProps}
            listProps={LIST_PROPS}
            quickReplyStyle={quickReplyStyle}
            quickReplyTextStyle={quickReplyTextStyle}
            quickReplyContainerStyle={quickReplyContainerStyle}
            onQuickReply={handleQuickReply}
            onSend={handleSend}
            renderAvatar={null}
            renderMessage={renderMessage}
            renderBubble={renderBubble}
            renderSystemMessage={renderSystemMessage}
            renderMessageText={renderMessageText}
            renderCustomView={renderCustomView}
            renderChatEmpty={renderChatEmpty}
            renderInputToolbar={renderInputToolbar}
        />
    );
};
