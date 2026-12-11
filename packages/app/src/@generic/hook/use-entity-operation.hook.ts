import * as Effect from 'effect/Effect';
import { useRef, useState } from 'react';

import { useSingleFlight } from './use-single-flight.hook';

import type { EntityOperationEnum } from '../enum/entity-operation.enum';
import type { AppServices } from '../runtime/app.runtime';
import type { MutationTracker } from '../type/mutation-tracker.type';

const UNSCOPED_KEY = Symbol('unscoped');

export const useEntityOperation = (scopeKey?: number | string) => {
    const activeKey = scopeKey ?? UNSCOPED_KEY;
    const { run, isLoading } = useSingleFlight(scopeKey);
    const mutatingKeyRef = useRef<number | string | symbol | null>(null);
    const [mutatingOperation, setMutatingOperation] = useState<EntityOperationEnum | null>(null);

    const start = <A, E>(operation: EntityOperationEnum, action: (trackMutation: MutationTracker) => Effect.Effect<A, E, AppServices>) => {
        const flightKey = activeKey;

        return void run(
            action(mutation =>
                Effect.sync(() => {
                    mutatingKeyRef.current = flightKey;
                    setMutatingOperation(operation);
                }).pipe(
                    Effect.andThen(mutation),
                    Effect.ensuring(
                        Effect.sync(() => {
                            if (mutatingKeyRef.current === flightKey) {
                                mutatingKeyRef.current = null;
                                setMutatingOperation(null);
                            }
                        })
                    )
                )
            )
        );
    };

    return { isPending: isLoading, mutatingOperation: isLoading ? mutatingOperation : null, start };
};
