import * as Effect from 'effect/Effect';
import { useRef, useState } from 'react';

import { UNSCOPED_FLIGHT_KEY } from '../constant/unscoped-flight-key.constant';

import { useSingleFlight } from './use-single-flight.hook';

import type { EntityOperationEnum } from '../enum/entity-operation.enum';
import type { AppServices } from '../runtime/app.runtime';
import type { FlightScopeKey } from '../type/flight-scope-key.type';
import type { MutationTracker } from '../type/mutation-tracker.type';

export const useEntityOperation = (scopeKey?: number | string) => {
    const activeKey = scopeKey ?? UNSCOPED_FLIGHT_KEY;
    const { run, isLoading } = useSingleFlight(scopeKey);
    const mutatingRunsRef = useRef(new Map<FlightScopeKey, number>());
    const nextMutationIdRef = useRef(0);
    const [mutatingOperations, setMutatingOperations] = useState<ReadonlyMap<FlightScopeKey, EntityOperationEnum>>(() => new Map());

    const start = <A, E>(operation: EntityOperationEnum, action: (trackMutation: MutationTracker) => Effect.Effect<A, E, AppServices>) => {
        const flightKey = activeKey;

        return void run(
            action(mutation =>
                Effect.acquireUseRelease(
                    Effect.sync(() => {
                        const mutationId = nextMutationIdRef.current + 1;
                        nextMutationIdRef.current = mutationId;
                        mutatingRunsRef.current.set(flightKey, mutationId);
                        setMutatingOperations(current => new Map(current).set(flightKey, operation));

                        return mutationId;
                    }),
                    () => mutation,
                    mutationId =>
                        Effect.sync(() => {
                            if (mutatingRunsRef.current.get(flightKey) !== mutationId) {
                                return;
                            }

                            mutatingRunsRef.current.delete(flightKey);
                            setMutatingOperations(current => {
                                if (!current.has(flightKey)) {
                                    return current;
                                }

                                const next = new Map(current);
                                next.delete(flightKey);

                                return next;
                            });
                        })
                )
            )
        );
    };

    return { isPending: isLoading, mutatingOperation: mutatingOperations.get(activeKey) ?? null, start };
};
