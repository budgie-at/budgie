import { logAndContinue } from '@budgie/contracts';
import * as Effect from 'effect/Effect';
import { useRef, useState } from 'react';

import { appRuntime } from '../runtime/app.runtime';

import type { AppServices } from '../runtime/app.runtime';

const UNSCOPED_KEY = Symbol('unscoped');

export const useSingleFlight = (scopeKey?: number | string) => {
    const inFlightKeyRef = useRef<number | string | symbol | null>(null);
    const [loadingKey, setLoadingKey] = useState<number | string | symbol | null>(null);
    const activeKey = scopeKey ?? UNSCOPED_KEY;
    const isLoading = loadingKey === activeKey;

    const run = <A, E>(action: Effect.Effect<A, E, AppServices>): Promise<void> => {
        if (inFlightKeyRef.current === activeKey) {
            return Promise.resolve();
        }

        const flightKey = activeKey;
        inFlightKeyRef.current = flightKey;
        setLoadingKey(flightKey);

        return appRuntime.runPromise(
            logAndContinue(action).pipe(
                Effect.asVoid,
                Effect.ensuring(
                    Effect.sync(() => {
                        if (inFlightKeyRef.current === flightKey) {
                            inFlightKeyRef.current = null;
                        }

                        setLoadingKey(current => (current === flightKey ? null : current));
                    })
                )
            )
        );
    };

    return { isLoading, run };
};
