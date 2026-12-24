import { filterTranscriptionTokens } from '@budgie/ai';
import { useAtomValue } from '@effect/atom-react/Hooks';
import { useLingui } from '@lingui/react/macro';
import * as Effect from 'effect/Effect';
import * as Fiber from 'effect/Fiber';
import * as Atom from 'effect/reactivity/Atom';
import { useRef, useState } from 'react';

import { isDefined } from '@rnw-community/shared';

import { appAtomRegistry } from '../../@generic/constant/app-atom-registry.constant';
import { appRuntime } from '../../@generic/runtime/app.runtime';
import { useLocaleInfo } from '../../i18n/hook/use-locale-info.hook';
import { aiModelDownloadSnapshotAtom, sttSnapshotAtom } from '../constant/ai-snapshot-atoms.constant';
import { AiSubsystemNameEnum } from '../enum/ai-subsystem-name.enum';
import { AiSubsystemStatusEnum } from '../enum/ai-subsystem-status.enum';
import { SttService } from '../service/stt.service';
import { isSpeechToTextLanguage } from '../type-guard/is-speech-to-text-language.type-guard';
import { sumAiModelDownloadBytes } from '../utils/sum-ai-model-download-bytes.util';

import { useSttResidency } from './use-stt-residency.hook';

import type { AppServices } from '../../@generic/runtime/app.runtime';
import type * as Cause from 'effect/Cause';
import type { RefObject } from 'react';

type SttStatus = 'idle' | 'streaming' | 'processing';

interface UseSttReturn {
    readonly status: SttStatus;
    readonly transcription: string;
    readonly partialTranscription: string;
    readonly isReady: boolean;
    readonly downloadProgress: number;
    readonly startStream: () => Effect.Effect<boolean, Cause.YieldableError, AppServices>;
    readonly insertAudio: (samples: Float32Array) => void;
    readonly stopStream: () => Effect.Effect<string, never, AppServices>;
    readonly cancelStream: () => void;
}

const sttWithDownloadAtom = Atom.make(get => ({
    ...get(sttSnapshotAtom),
    downloadProgress: sumAiModelDownloadBytes([get(aiModelDownloadSnapshotAtom).models[AiSubsystemNameEnum.STT]]).ratio
}));

const startSttStream = (
    languageCode: string,
    startFiberRef: RefObject<Fiber.Fiber<unknown, unknown> | null>,
    residency: ReturnType<typeof useSttResidency>,
    onBaseTranscription: (committedTranscription: string) => void
) =>
    Effect.gen(function* () {
        const previousStartFiber = startFiberRef.current;

        if (isDefined(previousStartFiber)) {
            yield* Fiber.interrupt(previousStartFiber);
        }

        startFiberRef.current = yield* Effect.fiber;
        const language = isSpeechToTextLanguage(languageCode) ? languageCode : null;

        if (!(yield* residency.acquireSttResidency())) {
            return false;
        }

        yield* Effect.ignore(Effect.flatMap(SttService, sttService => sttService.stopStream(false)));
        onBaseTranscription(appAtomRegistry.get(sttSnapshotAtom).committedTranscription);
        const isStreaming = yield* Effect.isSuccess(Effect.flatMap(SttService, sttService => sttService.streamStart(language)));

        if (!isStreaming) {
            residency.releaseSttResidency();

            return false;
        }

        return true;
    }).pipe(
        Effect.ensuring(
            Effect.sync(() => {
                startFiberRef.current = null;
            })
        )
    );

export const useStt = (): UseSttReturn => {
    const { t } = useLingui();
    const locale = useLocaleInfo();

    const sttSnapshot = useAtomValue(sttWithDownloadAtom);

    const [status, setStatus] = useState<SttStatus>('idle');
    const [baseTranscription, setBaseTranscription] = useState('');
    const startFiberRef = useRef<Fiber.Fiber<unknown, unknown> | null>(null);
    const residency = useSttResidency();

    const startStream = () =>
        startSttStream(locale.languageCode, startFiberRef, residency, setBaseTranscription).pipe(
            Effect.tap(started =>
                Effect.sync(() => {
                    if (started) {
                        setStatus('streaming');
                    }
                })
            )
        );

    const insertAudio = (samples: Float32Array) => {
        if (status !== 'streaming') {
            return;
        }

        appRuntime.runFork(Effect.map(SttService, sttService => void sttService.streamInsert(samples)));
    };

    const committedTranscription = sttSnapshot.committedTranscription.startsWith(baseTranscription)
        ? sttSnapshot.committedTranscription.slice(baseTranscription.length)
        : sttSnapshot.committedTranscription;
    const transcription = filterTranscriptionTokens(committedTranscription);
    const partialTranscription = filterTranscriptionTokens(sttSnapshot.nonCommittedTranscription);

    const stopStream = () =>
        Effect.suspend(() => {
            setStatus('processing');

            return Effect.flatMap(SttService, sttService => sttService.stopStream(true)).pipe(
                Effect.map(text => filterTranscriptionTokens(text).trim()),
                Effect.catch(() => Effect.die(new Error(t`Transcription failed`))),
                Effect.ensuring(
                    Effect.sync(() => {
                        residency.releaseSttResidency();
                        setStatus(currentStatus => (currentStatus === 'processing' ? 'idle' : currentStatus));
                    })
                )
            );
        });

    const cancelStream = () => {
        if (isDefined(startFiberRef.current)) {
            appRuntime.runFork(Fiber.interrupt(startFiberRef.current));
        }

        setStatus('idle');
        appRuntime.runFork(Effect.ignore(Effect.flatMap(SttService, sttService => sttService.stopStream(false))));
        residency.releaseSttResidency();
    };

    return {
        status,
        transcription,
        partialTranscription,
        isReady: sttSnapshot.status === AiSubsystemStatusEnum.READY,
        downloadProgress: sttSnapshot.downloadProgress,
        startStream,
        insertAudio,
        stopStream,
        cancelStream
    };
};
