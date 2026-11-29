import { logAndContinue } from '@budgie/contracts';
import * as Effect from 'effect/Effect';
import { useEffect, useEffectEvent, useRef, useState } from 'react';

import { appRuntime } from '../../../@generic/runtime/app.runtime';
import { useRecording } from '../../../ai/hook/use-recording.hook';
import { useStt } from '../../../ai/hook/use-stt.hook';
import { FinanceChatDictationControls } from '../finance-chat-dictation-controls/finance-chat-dictation-controls';

interface Props {
    readonly onFinish: (transcript: string) => void;
    readonly onCancel: () => void;
}

const TRANSCRIPTION_TIMEOUT_MS = 5000;

const withTranscriptionTimeout = <E, R>(transcript: Effect.Effect<string, E, R>, cancelStream: () => void) =>
    transcript.pipe(
        Effect.catchDefect(defect => Effect.as(Effect.logError(defect), '')),
        Effect.timeoutOrElse({ duration: TRANSCRIPTION_TIMEOUT_MS, orElse: () => Effect.as(Effect.sync(cancelStream), '') })
    );

export const FinanceChatDictation = ({ onFinish, onCancel }: Props) => {
    const stt = useStt();
    const isFinishedRef = useRef(false);
    const isUnmountedRef = useRef(false);
    const [isRecording, setIsRecording] = useState(false);
    const [isTranscribing, setIsTranscribing] = useState(false);

    const finish = () => {
        if (isFinishedRef.current) {
            return;
        }

        isFinishedRef.current = true;
        setIsTranscribing(true);
        appRuntime.runFork(
            logAndContinue(
                withTranscriptionTimeout(stt.stopStream(), stt.cancelStream).pipe(
                    Effect.flatMap(transcript =>
                        Effect.sync(() => {
                            if (!isUnmountedRef.current) {
                                onFinish(transcript);
                            }
                        })
                    )
                )
            )
        );
    };

    const recording = useRecording({ onAudioBuffer: stt.insertAudio, onSilenceDetected: finish });

    const abort = () => {
        isFinishedRef.current = true;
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
        isUnmountedRef.current = false;
        appRuntime.runFork(
            logAndContinue(
                stt.startStream().pipe(
                    Effect.catch(error => Effect.as(Effect.logError(error), false)),
                    Effect.catchDefect(defect => Effect.as(Effect.logError(defect), false)),
                    Effect.flatMap(isStarted =>
                        Effect.sync(() => {
                            if (isFinishedRef.current) {
                                stt.cancelStream();
                            } else if (isStarted) {
                                recording.start();
                                setIsRecording(true);
                            } else {
                                isFinishedRef.current = true;
                                onFinish('');
                            }
                        })
                    )
                )
            )
        );
    });

    const handleUnmount = useEffectEvent(() => {
        isUnmountedRef.current = true;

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
            onCancel={handleCancelPress}
            onSend={handleSendPress}
        />
    );
};
