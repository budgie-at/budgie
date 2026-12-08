import { FinanceChatPhaseEnum, financeChatPhaseAtom } from '@budgie/finance-chat';
import { useAtomValue } from '@effect/atom-react/Hooks';
import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';

import { isNotEmptyString } from '@rnw-community/shared';

import { FinanceChatReadinessEnum } from '../enum/finance-chat-readiness.enum';
import { runFinanceChatConversation } from '../utils/run-finance-chat-conversation.util';

import { useFinanceChatReadiness } from './use-finance-chat-readiness.hook';
import { useIsFinanceChatVoiceAvailable } from './use-is-finance-chat-voice-available.hook';

const SPOKEN_WORD_PATTERN = /[\p{L}\p{N}]/u;

export const useFinanceChatDictationState = () => {
    const { voice = '' } = useLocalSearchParams<{ voice?: string }>();
    const [isDictating, setIsDictating] = useState(false);
    const [handledVoiceRequest, setHandledVoiceRequest] = useState('');
    const [isVoiceMissed, setIsVoiceMissed] = useState(false);
    const isAnswering = useAtomValue(financeChatPhaseAtom) === FinanceChatPhaseEnum.ANSWERING;
    const isVoiceAvailable = useIsFinanceChatVoiceAvailable();
    const isReady = useFinanceChatReadiness() === FinanceChatReadinessEnum.READY;
    const isVoiceRequested = isNotEmptyString(voice) && voice !== handledVoiceRequest;
    const isListening = isDictating || (isVoiceRequested && isVoiceAvailable && isReady && !isAnswering);

    const handleTyping = () => {
        setIsVoiceMissed(false);
    };

    const handleStart = () => {
        setIsVoiceMissed(false);
        setIsDictating(true);
    };

    const handleCancel = () => {
        setIsDictating(false);
        setHandledVoiceRequest(voice);
    };

    const handleFinish = (transcript: string) => {
        const trimmedTranscript = transcript.trim();
        const spokenQuestion = SPOKEN_WORD_PATTERN.test(trimmedTranscript) ? trimmedTranscript : '';

        setIsDictating(false);
        setHandledVoiceRequest(voice);
        setIsVoiceMissed(!isNotEmptyString(spokenQuestion));

        if (isNotEmptyString(spokenQuestion)) {
            runFinanceChatConversation(service => service.ask(spokenQuestion));
        }
    };

    return { isListening, isVoiceMissed, handleTyping, handleStart, handleCancel, handleFinish };
};
