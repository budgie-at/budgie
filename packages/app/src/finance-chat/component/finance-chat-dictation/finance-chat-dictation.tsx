import { UserIconNameEnum, logAndContinue } from '@budgie/contracts';
import { useLingui } from '@lingui/react/macro';
import * as Effect from 'effect/Effect';
import { useEffect, useEffectEvent, useRef } from 'react';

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

    const finish = () => {
        if (isFinishedRef.current) {
            return;
        }

        isFinishedRef.current = true;
        appRuntime.runFork(
            logAndContinue(
                stt.stopStream().pipe(
                    Effect.catchCause(cause => Effect.as(Effect.logError(cause), '')),
                    Effect.flatMap(transcript => Effect.sync(() => void onFinish(transcript)))
                )
            )
        );
    };

    const recording = useRecording({ onAudioBuffer: stt.insertAudio, onSilenceDetected: finish });

    const handleStopPress = () => {
        recording.stop();
        finish();
    };

    const handleMount = useEffectEvent(() => {
        appRuntime.runFork(
            logAndContinue(
                stt.startStream().pipe(
                    Effect.catchCause(cause => Effect.as(Effect.logError(cause), false)),
                    Effect.flatMap(isStarted =>
                        Effect.sync(() => {
                            if (isStarted) {
                                recording.start();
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
        if (!isFinishedRef.current) {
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
