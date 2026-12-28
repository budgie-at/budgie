import { FinanceChatPhaseEnum, financeChatPhaseAtom } from '@budgie/finance-chat';
import { useAtom, useAtomValue } from '@effect/atom-react/Hooks';
import * as Atom from 'effect/reactivity/Atom';
import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';

import { isNotEmptyString } from '@rnw-community/shared';

import { FinanceChatReadinessEnum } from '../enum/finance-chat-readiness.enum';
import { runFinanceChatConversation } from '../utils/run-finance-chat-conversation.util';

import { useFinanceChatReadiness } from './use-finance-chat-readiness.hook';
import { useIsFinanceChatVoiceAvailable } from './use-is-finance-chat-voice-available.hook';

const SPOKEN_WORD_PATTERN = /[\p{L}\p{N}]/u;
const handledVoiceRequestsAtom = Atom.keepAlive(Atom.make<ReadonlySet<string>>(new Set<string>()));

export const useFinanceChatDictationState = () => {
    const { voice = '' } = useLocalSearchParams<{ voice?: string }>();
    const [isDictating, setIsDictating] = useState(false);
    const [handledVoiceRequests, setHandledVoiceRequests] = useAtom(handledVoiceRequestsAtom);
    const [isVoiceMissed, setIsVoiceMissed] = useState(false);
    const isAnswering = useAtomValue(financeChatPhaseAtom) === FinanceChatPhaseEnum.ANSWERING;
    const isVoiceAvailable = useIsFinanceChatVoiceAvailable();
    const isReady = useFinanceChatReadiness() === FinanceChatReadinessEnum.READY;
    const isVoiceRequested = isNotEmptyString(voice) && !handledVoiceRequests.has(voice);
    const isListening = isDictating || (isVoiceRequested && isVoiceAvailable && isReady && !isAnswering);

    const handleTyping = () => {
        setIsVoiceMissed(false);
    };

    const handleStart = () => {
        setIsVoiceMissed(false);
        setIsDictating(true);
    };

    const consumeVoiceRequest = () => {
        setHandledVoiceRequests(requests => new Set(requests).add(voice));
    };

    const handleCancel = () => {
        setIsDictating(false);
        consumeVoiceRequest();
    };

    const handleFinish = (transcript: string) => {
        const trimmedTranscript = transcript.trim();
        const spokenQuestion = SPOKEN_WORD_PATTERN.test(trimmedTranscript) ? trimmedTranscript : '';

        setIsDictating(false);
        consumeVoiceRequest();
        setIsVoiceMissed(!isNotEmptyString(spokenQuestion));

        if (isNotEmptyString(spokenQuestion)) {
            runFinanceChatConversation(service => service.ask(spokenQuestion));
        }
    };

    return { isListening, isVoiceMissed, handleTyping, handleStart, handleCancel, handleFinish };
};
