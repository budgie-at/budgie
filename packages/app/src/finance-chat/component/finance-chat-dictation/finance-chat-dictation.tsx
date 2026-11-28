import { UserIconNameEnum, logAndContinue } from '@budgie/contracts';
import { useLingui } from '@lingui/react/macro';
import * as Effect from 'effect/Effect';
import { useEffect, useEffectEvent, useRef, useState } from 'react';

import { appRuntime } from '../../../@generic/runtime/app.runtime';
import { useRecording } from '../../../ai/hook/use-recording.hook';
import { useStt } from '../../../ai/hook/use-stt.hook';
import { FinanceChatSelector } from '../../selector/finance-chat.selector';
import { FinanceChatCircleButton } from '../finance-chat-circle-button/finance-chat-circle-button';

interface Props {
    readonly onFinish: (transcript: string) => void;
}

export const FinanceChatDictation = ({ onFinish }: Props) => {
    const { t } = useLingui();
    const stt = useStt();
    const isFinishedRef = useRef(false);
    const isUnmountedRef = useRef(false);
    const [isRecording, setIsRecording] = useState(false);

    const finish = () => {
        if (isFinishedRef.current) {
            return;
        }

        isFinishedRef.current = true;
        appRuntime.runFork(
            logAndContinue(
                stt.stopStream().pipe(
                    Effect.catchDefect(defect => Effect.as(Effect.logError(defect), '')),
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

    const handleStopPress = () => {
        if (isRecording) {
            recording.stop();
            finish();

            return;
        }

        isFinishedRef.current = true;
        recording.cancel();
        stt.cancelStream();
        onFinish('');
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
                                return;
                            }

                            if (isStarted) {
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
            isFinishedRef.current = true;
            recording.cancel();
            stt.cancelStream();
        }
    });

    useEffect(() => {
        handleMount();

        return () => void handleUnmount();
    }, []);

    return (
        <FinanceChatCircleButton
            icon={UserIconNameEnum.CircleStop}
            label={t`Stop dictation`}
            onPress={handleStopPress}
            isFilled
            testID={FinanceChatSelector.Composer.StopDictation}
        />
    );
};
