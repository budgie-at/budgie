import { vi } from 'bun:test';

import { beforeEach, describe, expect, it } from '@effect/vitest';
import * as Deferred from 'effect/Deferred';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as ManagedRuntime from 'effect/ManagedRuntime';

import { emptyFn } from '@rnw-community/shared';

const hookState = vi.hoisted<{
    cursor: number;
    slots: unknown[];
}>(() => ({
    cursor: 0,
    slots: []
}));

const testRuntime = vi.hoisted(() => ({
    runPromise: <A, E>(effect: Effect.Effect<A, E>): Promise<A> => {
        const runtime = ManagedRuntime.make(Layer.empty);

        return runtime.runPromise(effect);
    }
}));

vi.mock('react', () => {
    const isCallable = (value: unknown): value is (...args: readonly unknown[]) => unknown => typeof value === 'function';

    return {
        useRef: (initialValue: unknown) => {
            const slotIndex = hookState.cursor;
            hookState.cursor += 1;

            if (slotIndex >= hookState.slots.length) {
                hookState.slots.push({ current: initialValue });
            }

            return hookState.slots[slotIndex];
        },
        useState: (initialValue: unknown) => {
            const slotIndex = hookState.cursor;
            hookState.cursor += 1;

            if (slotIndex >= hookState.slots.length) {
                hookState.slots.push(isCallable(initialValue) ? initialValue() : initialValue);
            }

            const setState = (updater: unknown) => {
                const current = hookState.slots[slotIndex];
                hookState.slots[slotIndex] = isCallable(updater) ? updater(current) : updater;
            };

            return [hookState.slots[slotIndex], setState] as const;
        }
    };
});

vi.mock('../src/@generic/runtime/app.runtime', () => ({
    appRuntime: {
        runPromise: <A, E>(effect: Effect.Effect<A, E>) => testRuntime.runPromise(effect)
    }
}));

import { EntityOperationEnum } from '../src/@generic/enum/entity-operation.enum';
import { useEntityOperation } from '../src/@generic/hook/use-entity-operation.hook';
import { useSingleFlight } from '../src/@generic/hook/use-single-flight.hook';

const renderHook = <T>(render: () => T): T => {
    hookState.cursor = 0;

    return render();
};

const flushMicrotasks = Effect.promise(() => Promise.resolve().then(emptyFn).then(emptyFn));

describe('useSingleFlight', () => {
    beforeEach(() => {
        hookState.cursor = 0;
        hookState.slots = [];
    });

    it.effect('tracks concurrent recycled scopes independently and suppresses duplicate runs per scope', () =>
        Effect.gen(function* () {
            const gateA = yield* Deferred.make<void>();
            const gateB = yield* Deferred.make<void>();
            let executionsA = 0;

            const firstA = renderHook(() => useSingleFlight('A'));
            expect(firstA.isLoading).toBe(false);

            const runA = firstA.run(
                Effect.sync(() => {
                    executionsA += 1;
                }).pipe(Effect.andThen(Deferred.await(gateA)))
            );

            expect(renderHook(() => useSingleFlight('A')).isLoading).toBe(true);

            const recycledB = renderHook(() => useSingleFlight('B'));
            expect(recycledB.isLoading).toBe(false);

            const runB = recycledB.run(Deferred.await(gateB));
            expect(renderHook(() => useSingleFlight('B')).isLoading).toBe(true);

            const returnedA = renderHook(() => useSingleFlight('A'));
            expect(returnedA.isLoading).toBe(true);

            yield* Effect.promise(() =>
                returnedA.run(
                    Effect.sync(() => {
                        executionsA += 1;
                    })
                )
            );
            expect(executionsA).toBe(1);

            yield* Deferred.succeed(gateB, void 0);
            yield* Effect.promise(() => runB);

            expect(renderHook(() => useSingleFlight('B')).isLoading).toBe(false);
            expect(renderHook(() => useSingleFlight('A')).isLoading).toBe(true);

            yield* Deferred.succeed(gateA, void 0);
            yield* Effect.promise(() => runA);

            expect(renderHook(() => useSingleFlight('A')).isLoading).toBe(false);
        })
    );
});

describe('useEntityOperation', () => {
    beforeEach(() => {
        hookState.cursor = 0;
        hookState.slots = [];
    });

    it.effect('isolates mutatingOperation per scope across recycled rows and concurrent mutations', () =>
        Effect.gen(function* () {
            const mutationGateA = yield* Deferred.make<void>();
            const confirmGateB = yield* Deferred.make<void>();
            const mutationGateB = yield* Deferred.make<void>();

            renderHook(() => useEntityOperation(1)).start(EntityOperationEnum.DELETE, trackMutation =>
                trackMutation(Deferred.await(mutationGateA))
            );
            yield* flushMicrotasks;

            const stateA = renderHook(() => useEntityOperation(1));
            expect(stateA.isPending).toBe(true);
            expect(stateA.mutatingOperation).toBe(EntityOperationEnum.DELETE);

            const recycledB = renderHook(() => useEntityOperation(2));
            expect(recycledB.isPending).toBe(false);
            expect(recycledB.mutatingOperation).toBeNull();

            recycledB.start(EntityOperationEnum.MERGE, trackMutation =>
                Deferred.await(confirmGateB).pipe(Effect.andThen(trackMutation(Deferred.await(mutationGateB))))
            );
            yield* flushMicrotasks;

            const awaitingConfirmB = renderHook(() => useEntityOperation(2));
            expect(awaitingConfirmB.isPending).toBe(true);
            expect(awaitingConfirmB.mutatingOperation).toBeNull();

            yield* Deferred.succeed(confirmGateB, void 0);
            yield* flushMicrotasks;

            const mutatingB = renderHook(() => useEntityOperation(2));
            expect(mutatingB.isPending).toBe(true);
            expect(mutatingB.mutatingOperation).toBe(EntityOperationEnum.MERGE);

            const concurrentA = renderHook(() => useEntityOperation(1));
            expect(concurrentA.isPending).toBe(true);
            expect(concurrentA.mutatingOperation).toBe(EntityOperationEnum.DELETE);

            yield* Deferred.succeed(mutationGateA, void 0);
            yield* flushMicrotasks;

            const settledA = renderHook(() => useEntityOperation(1));
            expect(settledA.isPending).toBe(false);
            expect(settledA.mutatingOperation).toBeNull();

            const stillMutatingB = renderHook(() => useEntityOperation(2));
            expect(stillMutatingB.isPending).toBe(true);
            expect(stillMutatingB.mutatingOperation).toBe(EntityOperationEnum.MERGE);

            yield* Deferred.succeed(mutationGateB, void 0);
            yield* flushMicrotasks;

            const settledB = renderHook(() => useEntityOperation(2));
            expect(settledB.isPending).toBe(false);
            expect(settledB.mutatingOperation).toBeNull();
        })
    );
});
