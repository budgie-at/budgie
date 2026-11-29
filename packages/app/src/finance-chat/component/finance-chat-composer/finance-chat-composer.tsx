import { useAtomValue } from '@effect/atom-react/Hooks';
import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';

import { isNotEmptyString } from '@rnw-community/shared';

import { financeChatPhaseAtom } from '../../constant/finance-chat-atoms.constant';
import { FinanceChatPhaseEnum } from '../../enum/finance-chat-phase.enum';
import { useIsFinanceChatVoiceAvailable } from '../../hook/use-is-finance-chat-voice-available.hook';
import { runFinanceChatConversation } from '../../utils/run-finance-chat-conversation.util';
import { FinanceChatComposerInput } from '../finance-chat-composer-input/finance-chat-composer-input';
import { FinanceChatDictation } from '../finance-chat-dictation/finance-chat-dictation';

const SPOKEN_WORD_PATTERN = /[\p{L}\p{N}]/u;

export const FinanceChatComposer = () => {
    const { voice = '' } = useLocalSearchParams<{ voice?: string }>();
    const [isDictating, setIsDictating] = useState(false);
    const [handledVoiceRequest, setHandledVoiceRequest] = useState('');
    const [isVoiceMissed, setIsVoiceMissed] = useState(false);
    const isAnswering = useAtomValue(financeChatPhaseAtom) === FinanceChatPhaseEnum.ANSWERING;
    const isVoiceAvailable = useIsFinanceChatVoiceAvailable();
    const isVoiceRequested = isNotEmptyString(voice) && voice !== handledVoiceRequest;
    const isListening = isDictating || (isVoiceRequested && isVoiceAvailable && !isAnswering);

    const handleTyping = () => {
        setIsVoiceMissed(false);
    };

    const handleStartDictation = () => {
        setIsVoiceMissed(false);
        setIsDictating(true);
    };

    const handleDictationCancel = () => {
        setIsDictating(false);
        setHandledVoiceRequest(voice);
    };

    const handleDictationFinish = (transcript: string) => {
        const trimmedTranscript = transcript.trim();
        const spokenQuestion = SPOKEN_WORD_PATTERN.test(trimmedTranscript) ? trimmedTranscript : '';

        setIsDictating(false);
        setHandledVoiceRequest(voice);
        setIsVoiceMissed(!isNotEmptyString(spokenQuestion));

        if (isNotEmptyString(spokenQuestion)) {
            runFinanceChatConversation(service => service.ask(spokenQuestion));
        }
    };

    if (isListening) {
        return <FinanceChatDictation onFinish={handleDictationFinish} onCancel={handleDictationCancel} />;
    }

    return <FinanceChatComposerInput isVoiceMissed={isVoiceMissed} onTyping={handleTyping} onStartDictation={handleStartDictation} />;
};
