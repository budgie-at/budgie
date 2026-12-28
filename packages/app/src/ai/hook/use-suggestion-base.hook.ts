import { SuggestionStatus, UseSuggestionReturnInterface } from '@budgie/ai';
import { useAtomMount, useAtomValue } from '@effect/atom-react/Hooks';
import { useEffect, useEffectEvent, useRef, useState } from 'react';

import { emptyFn } from '@rnw-community/shared';

import { useFocusRefreshVersion } from '../../@generic/hook/use-focus-refresh-version.hook';
import { appRuntime } from '../../@generic/runtime/app.runtime';
import { aiModelResidencyAtom } from '../constant/ai-model-residency-atom.constant';
import { embeddingProgressSnapshotAtom } from '../constant/ai-snapshot-atoms.constant';
import { EMBEDDING_COMPLETENESS_THRESHOLD } from '../constant/embedding-completeness-threshold.constant';
import { AiSubsystemNameEnum } from '../enum/ai-subsystem-name.enum';
import { resolveSuggestionResult } from '../utils/resolve-suggestion-result.util';
import { runSuggestionRequest } from '../utils/run-suggestion-request.util';

import type { AppServices } from '../../@generic/runtime/app.runtime';
import type { SuggestionRequestInterface } from '../interface/suggestion-request.interface';
import type { SuggestionResultInterface } from '../interface/suggestion-result.interface';
import type * as Cause from 'effect/Cause';
import type * as Effect from 'effect/Effect';

interface UseSuggestionBaseParams<T> {
    readonly enabled: boolean;
    readonly readyChecks: readonly boolean[];
    readonly scopeKeyParts: readonly unknown[];
    readonly sourceKey?: string | null;
    readonly comment: string;
    readonly fetchSuggestions: () => Effect.Effect<T[], Cause.YieldableError, AppServices>;
}

interface UseSuggestionBaseReturn<T> extends UseSuggestionReturnInterface<T> {
    readonly refresh: () => void;
}

export const useSuggestionBase = <T>(params: UseSuggestionBaseParams<T>): UseSuggestionBaseReturn<T> => {
    const { enabled, readyChecks, scopeKeyParts, sourceKey = null, comment, fetchSuggestions } = params;
    const scopeKey = JSON.stringify(scopeKeyParts);
    const isReady = enabled && readyChecks.every(Boolean);

    const [result, setResult] = useState<SuggestionResultInterface<T>>({
        request: null,
        status: 'idle',
        suggestions: []
    });
    const lastRequestRef = useRef<SuggestionRequestInterface | null>(null);
    const { refresh, refreshVersion } = useFocusRefreshVersion();
    const startFetchSuggestions = useEffectEvent(() => fetchSuggestions());
    const progress = useAtomValue(embeddingProgressSnapshotAtom, snapshot => snapshot.percent);
    const isEmbeddingIncomplete = progress < EMBEDDING_COMPLETENESS_THRESHOLD;

    useAtomMount(aiModelResidencyAtom(enabled ? AiSubsystemNameEnum.EMBEDDING : null));

    useEffect(() => {
        if (!isReady) {
            return emptyFn;
        }

        const request = { scopeKey, sourceKey, comment };
        const fiber = appRuntime.runFork(runSuggestionRequest(request, lastRequestRef.current, startFetchSuggestions(), setResult));
        lastRequestRef.current = request;

        return () => {
            fiber.interruptUnsafe();
        };
    }, [isReady, scopeKey, sourceKey, comment, refreshVersion, isEmbeddingIncomplete]);

    const currentResult = resolveSuggestionResult(result, { scopeKey, sourceKey, comment });
    const isInitializing = enabled && !isReady && currentResult.status === 'idle';
    const status: SuggestionStatus = isInitializing ? 'initializing' : currentResult.status;

    return { status, suggestions: currentResult.suggestions, refresh };
};
