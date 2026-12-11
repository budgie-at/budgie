import { logAndContinue } from '@budgie/contracts';
import * as Effect from 'effect/Effect';
import { useRef, useState } from 'react';

import { UNSCOPED_FLIGHT_KEY } from '../constant/unscoped-flight-key.constant';
import { appRuntime } from '../runtime/app.runtime';

import type { AppServices } from '../runtime/app.runtime';
import type { FlightScopeKey } from '../type/flight-scope-key.type';

export const useSingleFlight = (scopeKey?: number | string) => {
    const inFlightRunsRef = useRef(new Map<FlightScopeKey, number>());
    const nextRunIdRef = useRef(0);
    const [inFlightScopes, setInFlightScopes] = useState<ReadonlySet<FlightScopeKey>>(() => new Set());
    const activeKey = scopeKey ?? UNSCOPED_FLIGHT_KEY;

    const run = <A, E>(action: Effect.Effect<A, E, AppServices>): Promise<void> => {
        if (inFlightRunsRef.current.has(activeKey)) {
            return Promise.resolve();
        }

        const flightKey = activeKey;
        const runId = nextRunIdRef.current + 1;
        nextRunIdRef.current = runId;
        inFlightRunsRef.current.set(flightKey, runId);
        setInFlightScopes(current => new Set(current).add(flightKey));

        return appRuntime.runPromise(
            logAndContinue(action).pipe(
                Effect.asVoid,
                Effect.ensuring(
                    Effect.sync(() => {
                        if (inFlightRunsRef.current.get(flightKey) !== runId) {
                            return;
                        }

                        inFlightRunsRef.current.delete(flightKey);
                        setInFlightScopes(current => {
                            if (!current.has(flightKey)) {
                                return current;
                            }

                            const next = new Set(current);
                            next.delete(flightKey);

                            return next;
                        });
                    })
                )
            )
        );
    };

    return { isLoading: inFlightScopes.has(activeKey), run };
};
