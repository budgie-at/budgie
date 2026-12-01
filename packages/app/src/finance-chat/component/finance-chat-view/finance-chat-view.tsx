import { financeChatMessagesAtom } from '@budgie/finance-chat';
import { useAtomValue } from '@effect/atom-react/Hooks';
import { useCallback, useMemo } from 'react';
import { View } from 'react-native';
import { GiftedChat, disableMaintenanceNotice } from 'react-native-gifted-chat';
import { useKeyboardState } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { isDefined } from '@rnw-community/shared';

import { USER_CHAT_ACTOR } from '../../constant/finance-chat-actor.constant';
import { FinanceChatSelector } from '../../selector/finance-chat.selector';
import { mapFinanceChatMessagesToGifted } from '../../utils/map-finance-chat-messages-to-gifted.util';
import { FinanceChatEmptyState } from '../finance-chat-empty-state/finance-chat-empty-state';
import { FinanceChatFooterContent } from '../finance-chat-footer-content/finance-chat-footer-content';
import { FinanceChatRow } from '../finance-chat-row/finance-chat-row';
import { FinanceChatStreamingFooter } from '../finance-chat-streaming-footer/finance-chat-streaming-footer';

import type { FinanceGiftedMessageInterface } from '../../interface/finance-gifted-message.interface';
import type { MessageProps } from 'react-native-gifted-chat';

disableMaintenanceNotice();

const LIST_CONTENT_STYLE = { flexGrow: 1 } as const;
const INVERTED_EMPTY_STYLE = { transform: [{ scaleY: -1 }] } as const;
const LIST_PROPS = {
    testID: FinanceChatSelector.List,
    keyboardDismissMode: 'interactive',
    keyboardShouldPersistTaps: 'handled',
    showsVerticalScrollIndicator: false,
    contentContainerStyle: LIST_CONTENT_STYLE
} as const;

const renderEmptyDay = () => null;

interface Props {
    readonly headerHeight: number;
}

export const FinanceChatView = ({ headerHeight }: Props) => {
    const messages = useAtomValue(financeChatMessagesAtom);
    const insets = useSafeAreaInsets();
    const isKeyboardVisible = useKeyboardState(state => state.isVisible);
    const giftedMessages = useMemo(() => mapFinanceChatMessagesToGifted(messages), [messages]);
    const keyboardAvoidingViewProps = useMemo(() => ({ keyboardVerticalOffset: insets.top + headerHeight }), [insets.top, headerHeight]);
    const toolbarStyle = useMemo(() => ({ paddingBottom: isKeyboardVisible ? 0 : insets.bottom }), [isKeyboardVisible, insets.bottom]);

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
    const renderInputToolbar = useCallback(
        () => (
            <View className="bg-surface" style={toolbarStyle}>
                <FinanceChatFooterContent />
            </View>
        ),
        [toolbarStyle]
    );

    return (
        <GiftedChat<FinanceGiftedMessageInterface>
            messages={giftedMessages}
            user={USER_CHAT_ACTOR}
            disableKeyboardProvider
            isDayAnimationEnabled={false}
            isScrollToBottomEnabled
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
