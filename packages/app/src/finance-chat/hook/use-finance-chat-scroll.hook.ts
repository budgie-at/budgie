import { FinanceChatMessageKindEnum, financeChatMessagesAtom } from '@budgie/finance-chat';
import { useAtomValue } from '@effect/atom-react/Hooks';
import { useEffect, useRef } from 'react';
import { KeyboardEvents } from 'react-native-keyboard-controller';

import { isDefined } from '@rnw-community/shared';

import { useReducedMotion } from '../../@generic/hook/use-reduced-motion.hook';

import type { FinanceGiftedMessageInterface } from '../interface/finance-gifted-message.interface';
import type { LayoutChangeEvent } from 'react-native';
import type { FlatList } from 'react-native-gesture-handler';

const ANSWER_TOP_GAP = 10;

export const useFinanceChatScroll = () => {
    const isReducedMotion = useReducedMotion();
    const latestMessage = useAtomValue(financeChatMessagesAtom).at(-1);
    const latestMessageId = latestMessage?.id;
    const opensAtTop =
        latestMessage?.kind === FinanceChatMessageKindEnum.ASSISTANT &&
        latestMessage.sources.some(source => isDefined(source.insightKind) || source.table === true);
    const messagesContainerRef = useRef<FlatList<FinanceGiftedMessageInterface>>(null);
    const alignedMessageIdRef = useRef(latestMessageId);
    const answerHeightRef = useRef<number | null>(null);
    const listHeightRef = useRef(0);

    useEffect(() => {
        if (opensAtTop) {
            return;
        }

        answerHeightRef.current = null;

        if (isDefined(latestMessageId)) {
            messagesContainerRef.current?.scrollToOffset({ offset: 0, animated: !isReducedMotion });
        }
    }, [latestMessageId, opensAtTop, isReducedMotion]);

    useEffect(() => {
        const subscription = KeyboardEvents.addListener('keyboardWillShow', () => {
            answerHeightRef.current = null;
        });

        return () => void subscription.remove();
    }, []);

    const alignAnswer = () => {
        if (isDefined(answerHeightRef.current)) {
            const offset = Math.max(answerHeightRef.current + ANSWER_TOP_GAP - listHeightRef.current, 0);

            messagesContainerRef.current?.scrollToOffset({ offset, animated: offset === 0 && !isReducedMotion });
        }
    };

    const handleMessageLayout = (messageId: FinanceGiftedMessageInterface['_id'], height: number) => {
        const isNewAnswer = messageId !== alignedMessageIdRef.current;

        if (opensAtTop && messageId === latestMessageId && (isNewAnswer || isDefined(answerHeightRef.current))) {
            alignedMessageIdRef.current = latestMessageId;
            answerHeightRef.current = height;
            alignAnswer();
        }
    };

    const handleListLayout = (event: Pick<LayoutChangeEvent, 'nativeEvent'>) => {
        listHeightRef.current = event.nativeEvent.layout.height;
        alignAnswer();
    };

    const handleScrollBeginDrag = () => {
        answerHeightRef.current = null;
    };

    return { messagesContainerRef, handleMessageLayout, handleListLayout, handleScrollBeginDrag };
};
