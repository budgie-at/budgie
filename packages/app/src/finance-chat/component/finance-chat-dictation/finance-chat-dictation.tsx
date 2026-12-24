import { logAndContinue } from '@budgie/contracts';
import * as Effect from 'effect/Effect';
import * as Fiber from 'effect/Fiber';
import { useEffect, useEffectEvent, useRef, useState } from 'react';

import { isDefined, isNotEmptyString } from '@rnw-community/shared';

import { appRuntime } from '../../../@generic/runtime/app.runtime';
import { useRecording } from '../../../ai/hook/use-recording.hook';
import { useStt } from '../../../ai/hook/use-stt.hook';
import { withTranscriptionTimeout } from '../../utils/with-transcription-timeout.util';
import { FinanceChatDictationControls } from '../finance-chat-dictation-controls/finance-chat-dictation-controls';

interface Props {
    readonly onFinish: (transcript: string) => void;
    readonly onCancel: () => void;
}

export const FinanceChatDictation = ({ onFinish, onCancel }: Props) => {
    const stt = useStt();
    const isFinishedRef = useRef(false);
    const startFiberRef = useRef<Fiber.Fiber<unknown, unknown> | null>(null);
    const finishFiberRef = useRef<Fiber.Fiber<unknown, unknown> | null>(null);
    const [isRecording, setIsRecording] = useState(false);
    const [isTranscribing, setIsTranscribing] = useState(false);

    const finish = () => {
        if (isFinishedRef.current) {
            return;
        }

        isFinishedRef.current = true;
        setIsTranscribing(true);
        finishFiberRef.current = appRuntime.runFork(
            logAndContinue(
                withTranscriptionTimeout(stt.stopStream(), stt.cancelStream).pipe(
                    Effect.onInterrupt(() => Effect.sync(stt.cancelStream)),
                    Effect.flatMap(transcript => Effect.sync(() => void onFinish(transcript)))
                )
            )
        );
    };

    const recording = useRecording({ onAudioBuffer: stt.insertAudio, onSilenceDetected: finish, onStartFailed: finish });

    const abort = () => {
        isFinishedRef.current = true;

        if (isDefined(startFiberRef.current)) {
            startFiberRef.current.interruptUnsafe();
        }

        recording.cancel();
        stt.cancelStream();
    };

    const handleCancelPress = () => {
        onCancel();
        abort();
    };

    const handleSendPress = () => {
        recording.stop();
        finish();
    };

    const handleMount = useEffectEvent(() => {
        startFiberRef.current = appRuntime.runFork(
            logAndContinue(
                stt.startStream().pipe(
                    Effect.catch(error => Effect.as(Effect.logError(error), false)),
                    Effect.catchDefect(defect => Effect.as(Effect.logError(defect), false)),
                    Effect.flatMap(isStarted =>
                        Effect.sync(() => {
                            if (!isFinishedRef.current) {
                                if (isStarted) {
                                    recording.start();
                                    setIsRecording(true);
                                } else {
                                    isFinishedRef.current = true;
                                    onFinish('');
                                }
                            }
                        })
                    )
                )
            )
        );
    });

    const handleUnmount = useEffectEvent(() => {
        if (isDefined(finishFiberRef.current)) {
            appRuntime.runFork(Fiber.interrupt(finishFiberRef.current));
        }
        if (!isFinishedRef.current) {
            abort();
        }
    });

    useEffect(() => {
        handleMount();

        return () => void handleUnmount();
    }, []);

    return (
        <FinanceChatDictationControls
            isRecording={isRecording}
            isTranscribing={isTranscribing}
            audioLevel={recording.audioLevel}
            liveText={[stt.transcription, stt.partialTranscription].filter(isNotEmptyString).join(' ').trim()}
            onCancel={handleCancelPress}
            onSend={handleSendPress}
        />
    );
};
