import * as Effect from 'effect/Effect';

import { useRunWhenFocused } from './use-run-when-focused.hook';
import { useSingleFlight } from './use-single-flight.hook';

import type { EmptyFn } from '@rnw-community/shared';

export const useScreenFlight = () => {
    const { isLoading, run } = useSingleFlight();
    const runWhenFocused = useRunWhenFocused();

    const finishWhenFocused = (action: EmptyFn) =>
        Effect.callback((resume: (effect: Effect.Effect<void>) => void) => {
            runWhenFocused(() => {
                action();
                resume(Effect.void);
            });
        });

    return { finishWhenFocused, isLoading, run };
};
