import { financeChatMessagesAtom } from '@budgie/finance-chat';
import { useAtomValue } from '@effect/atom-react/Hooks';
import { useCallback, useEffect, useMemo, useRef } from 'react';
import { Platform, View } from 'react-native';
import { GiftedChat, disableMaintenanceNotice } from 'react-native-gifted-chat';

import { isDefined } from '@rnw-community/shared';

import { useReducedMotion } from '../../../@generic/hook/use-reduced-motion.hook';
import { USER_CHAT_ACTOR } from '../../constant/finance-chat-actor.constant';
import { FinanceChatSelector } from '../../selector/finance-chat.selector';
import { mapFinanceChatMessagesToGifted } from '../../utils/map-finance-chat-messages-to-gifted.util';
import { FinanceChatEmptyState } from '../finance-chat-empty-state/finance-chat-empty-state';
import { FinanceChatFooterContent } from '../finance-chat-footer-content/finance-chat-footer-content';
import { FinanceChatRow } from '../finance-chat-row/finance-chat-row';
import { FinanceChatStreamingFooter } from '../finance-chat-streaming-footer/finance-chat-streaming-footer';

import type { FinanceGiftedMessageInterface } from '../../interface/finance-gifted-message.interface';
import type { FlatList } from 'react-native-gesture-handler';
import type { MessageProps } from 'react-native-gifted-chat';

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

const renderEmptyDay = () => null;
const renderInputToolbar = () => <FinanceChatFooterContent />;

interface Props {
    readonly contentTopOffset: number;
}

export const FinanceChatView = ({ contentTopOffset }: Props) => {
    const messages = useAtomValue(financeChatMessagesAtom);
    const isReducedMotion = useReducedMotion();
    const messagesContainerRef = useRef<FlatList<FinanceGiftedMessageInterface>>(null);
    const giftedMessages = useMemo(() => mapFinanceChatMessagesToGifted(messages), [messages]);
    const keyboardAvoidingViewProps = useMemo(() => ({ keyboardVerticalOffset: contentTopOffset }), [contentTopOffset]);
    const latestMessageId = messages.at(-1)?.id;

    useEffect(() => {
        if (isDefined(latestMessageId)) {
            messagesContainerRef.current?.scrollToOffset({ offset: 0, animated: !isReducedMotion });
        }
    }, [latestMessageId, isReducedMotion]);

    const renderMessage = useCallback(
        (messageProps: MessageProps<FinanceGiftedMessageInterface>) =>
            isDefined(messageProps.currentMessage) ? <FinanceChatRow message={messageProps.currentMessage.financeMessage} /> : <View />,
        []
    );
    const renderFooter = useCallback(() => <FinanceChatStreamingFooter />, []);
    const renderChatEmpty = useCallback(
        () => (
            <View className="flex-1" style={INVERTED_EMPTY_STYLE}>
                <FinanceChatEmptyState />
            </View>
        ),
        []
    );

    return (
        <GiftedChat<FinanceGiftedMessageInterface>
            messages={giftedMessages}
            user={USER_CHAT_ACTOR}
            messagesContainerRef={messagesContainerRef}
            disableKeyboardProvider
            isAlignedTop="auto"
            isDayAnimationEnabled={false}
            keyboardAvoidingViewProps={keyboardAvoidingViewProps}
            listProps={LIST_PROPS}
            renderDay={renderEmptyDay}
            renderMessage={renderMessage}
            renderFooter={renderFooter}
            renderChatEmpty={renderChatEmpty}
            renderInputToolbar={renderInputToolbar}
        />
    );
};
