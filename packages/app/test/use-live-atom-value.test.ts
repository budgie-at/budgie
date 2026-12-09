import { afterEach, beforeEach, describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as AsyncResult from 'effect/reactivity/AsyncResult';
import * as Atom from 'effect/reactivity/Atom';
import * as AtomRegistry from 'effect/reactivity/AtomRegistry';
import { vi } from 'vitest';

import { emptyFn, isDefined } from '@rnw-community/shared';

interface HookState {
    renderCount: number;
    hookIndex: number;
    refs: Map<number, { current: unknown }>;
    effectEvents: Map<
        number,
        { current: (...args: readonly unknown[]) => unknown; readonly wrapper: (...args: readonly unknown[]) => unknown }
    >;
    memos: Map<number, { readonly deps: readonly unknown[] | undefined; readonly value: unknown }>;
    effects: Map<number, { readonly deps: readonly unknown[] | undefined; cleanup: (() => void) | void }>;
    stores: Map<
        number,
        {
            subscribe: (listener: () => void) => () => void;
            getSnapshot: () => unknown;
            snapshot: unknown;
            unsubscribe: () => void;
        }
    >;
    pendingEffects: Array<() => void>;
    scheduleRender: () => void;
    trackPendingReadCount: number;
    registry: AtomRegistry.AtomRegistry | null;
}

const hookState = vi.hoisted<HookState>(() => ({
    renderCount: 0,
    hookIndex: 0,
    refs: new Map(),
    effectEvents: new Map(),
    memos: new Map(),
    effects: new Map(),
    stores: new Map(),
    pendingEffects: [],
    scheduleRender: () => void 0,
    trackPendingReadCount: 0,
    registry: null
}));

vi.mock('react', () => {
    const createContext = (defaultValue: unknown) => ({ _currentValue: defaultValue });
    const useContext = (context: { readonly _currentValue: unknown }) => {
        if (
            isDefined(hookState.registry) &&
            typeof context._currentValue === 'object' &&
            context._currentValue !== null &&
            'subscribe' in context._currentValue
        ) {
            return hookState.registry;
        }

        return context._currentValue;
    };
    const depsEqual = (left: readonly unknown[] | undefined, right: readonly unknown[] | undefined): boolean => {
        if (!isDefined(left) || !isDefined(right) || left.length !== right.length) {
            return false;
        }

        return left.every((item, index) => Object.is(item, right[index]));
    };
    const nextSlotIndex = (): number => {
        const index = hookState.hookIndex;
        hookState.hookIndex += 1;

        return index;
    };
    const useRef = (initialValue: unknown) => {
        const index = nextSlotIndex();
        const existing = hookState.refs.get(index);
        if (isDefined(existing)) {
            return existing;
        }
        const ref = { current: initialValue };
        hookState.refs.set(index, ref);

        return ref;
    };
    const readMemoized = (deps: readonly unknown[] | undefined, compute: () => unknown) => {
        const index = nextSlotIndex();
        const existing = hookState.memos.get(index);
        if (isDefined(existing) && depsEqual(existing.deps, deps)) {
            return existing.value;
        }
        const value = compute();
        hookState.memos.set(index, { deps, value });

        return value;
    };
    const useMemo = (factory: () => unknown, deps?: readonly unknown[]) => readMemoized(deps, factory);
    const useCallback = (callback: (...args: readonly unknown[]) => unknown, deps: readonly unknown[]) =>
        readMemoized(deps, () => callback);
    const useEffectEvent = (callback: (...args: readonly unknown[]) => unknown) => {
        const index = nextSlotIndex();
        const existing = hookState.effectEvents.get(index);
        if (isDefined(existing)) {
            existing.current = callback;

            return existing.wrapper;
        }
        const slot = {
            current: callback,
            wrapper: (...args: readonly unknown[]): unknown => slot.current(...args)
        };
        hookState.effectEvents.set(index, slot);

        return slot.wrapper;
    };
    const scheduleEffect = (effect: () => (() => void) | void, deps?: readonly unknown[]) => {
        const index = nextSlotIndex();
        const existing = hookState.effects.get(index);
        if (!isDefined(existing) || !depsEqual(existing.deps, deps)) {
            const slot: { readonly deps: readonly unknown[] | undefined; cleanup: (() => void) | void } = {
                deps,
                cleanup: existing?.cleanup
            };
            hookState.effects.set(index, slot);
            hookState.pendingEffects.push(() => {
                if (typeof slot.cleanup === 'function') {
                    slot.cleanup();
                }
                slot.cleanup = effect();
            });
        }
    };
    const useSyncExternalStore = (subscribe: (listener: () => void) => () => void, getSnapshot: () => unknown) => {
        const index = nextSlotIndex();
        const existing = hookState.stores.get(index);
        const snapshot = getSnapshot();

        if (isDefined(existing)) {
            existing.getSnapshot = getSnapshot;
            existing.snapshot = snapshot;
            if (!Object.is(existing.subscribe, subscribe)) {
                existing.unsubscribe();
                existing.subscribe = subscribe;
                existing.unsubscribe = subscribe(() => {
                    const nextSnapshot = existing.getSnapshot();
                    if (!Object.is(existing.snapshot, nextSnapshot)) {
                        existing.snapshot = nextSnapshot;
                        hookState.scheduleRender();
                    }
                });
            }
        } else {
            const slot = {
                subscribe,
                getSnapshot,
                snapshot,
                unsubscribe: emptyFn
            };
            slot.unsubscribe = subscribe(() => {
                const nextSnapshot = slot.getSnapshot();
                if (!Object.is(slot.snapshot, nextSnapshot)) {
                    slot.snapshot = nextSnapshot;
                    hookState.scheduleRender();
                }
            });
            hookState.stores.set(index, slot);
        }

        return snapshot;
    };

    return {
        createContext,
        use: useContext,
        useContext,
        useRef,
        useMemo,
        useCallback,
        useEffectEvent,
        useEffect: scheduleEffect,
        useLayoutEffect: scheduleEffect,
        useSyncExternalStore
    };
});

vi.mock('../src/@generic/context/reveal-gate.context', () => ({
    useRevealGateTrack: () => () => {
        hookState.trackPendingReadCount += 1;

        return emptyFn;
    }
}));

vi.mock('@effect/atom-react/Hooks', async () => {
    const react = await import('react');

    return {
        useAtomValue: <A, B>(atom: Atom.Atom<A>, selector: (value: A) => B): B => {
            const { registry } = hookState;
            if (!isDefined(registry)) {
                throw new Error('Missing test AtomRegistry');
            }
            const select = react.useMemo(() => {
                let last: { readonly source: A; readonly value: B } | undefined;

                return (source: A) => {
                    if (!isDefined(last) || !Object.is(last.source, source)) {
                        last = { source, value: selector(source) };
                    }

                    return last.value;
                };
            }, [selector]);

            return react.useSyncExternalStore(
                listener => registry.subscribe(atom, listener),
                () => select(registry.get(atom))
            );
        }
    };
});

import { resolveNextLiveResult, useLiveAtomValue } from '../src/@generic/hook/use-live-atom-value.hook';

const resetHookHost = (registry: AtomRegistry.AtomRegistry) => {
    for (const slot of hookState.effects.values()) {
        if (typeof slot.cleanup === 'function') {
            slot.cleanup();
        }
    }
    for (const slot of hookState.stores.values()) {
        slot.unsubscribe();
    }
    hookState.renderCount = 0;
    hookState.hookIndex = 0;
    hookState.refs.clear();
    hookState.effectEvents.clear();
    hookState.memos.clear();
    hookState.effects.clear();
    hookState.stores.clear();
    hookState.pendingEffects = [];
    hookState.scheduleRender = emptyFn;
    hookState.trackPendingReadCount = 0;
    hookState.registry = registry;
};

describe('resolveNextLiveResult', () => {
    it('returns next when settled is null', () => {
        const initial = AsyncResult.initial<number>(true);
        const success = AsyncResult.success(42);

        expect(resolveNextLiveResult(null, initial)).toBe(initial);
        expect(resolveNextLiveResult(null, success)).toBe(success);
    });

    it('preserves settled non-initial result when next is initial', () => {
        const settled = AsyncResult.success({ count: 1 });

        expect(resolveNextLiveResult(settled, AsyncResult.initial())).toBe(settled);
        expect(resolveNextLiveResult(settled, AsyncResult.initial(true))).toBe(settled);
    });

    it('preserves settled initial when next is another initial', () => {
        const settled = AsyncResult.initial<number>(false);

        expect(resolveNextLiveResult(settled, AsyncResult.initial(true))).toBe(settled);
    });

    it('returns settled on fast path for waiting transition without reading nested properties', () => {
        let propertyReadCount = 0;
        const payload = {
            get nested() {
                propertyReadCount += 1;

                return 'value';
            }
        };
        const settled = AsyncResult.success(payload);
        const waiting = AsyncResult.waiting(settled);

        expect(resolveNextLiveResult(settled, waiting)).toBe(settled);
        expect(propertyReadCount).toBe(0);
    });

    it('returns settled when structurally equal objects differ only by reference', () => {
        const buildPayload = () => ({
            date: new Date('2026-01-01T00:00:00.000Z'),
            items: [{ id: 1, tags: new Set(['a', 'b']) }],
            meta: new Map([['k', { value: 2 }]])
        });
        const settled = AsyncResult.success(buildPayload());
        const next = AsyncResult.success(buildPayload());

        expect(resolveNextLiveResult(settled, next)).toBe(settled);
    });

    it('returns next when nested structures differ', () => {
        const settled = AsyncResult.success({ items: [{ id: 1 }], meta: new Map([['k', 1]]) });
        const next = AsyncResult.success({ items: [{ id: 2 }], meta: new Map([['k', 1]]) });

        expect(resolveNextLiveResult(settled, next)).toBe(next);
    });

    it('handles failure transitions and preserves identical failure causes', () => {
        const firstFailure = AsyncResult.fail<string, number>('boom');
        const waitingFailure = AsyncResult.waiting(firstFailure);
        const differentFailure = AsyncResult.fail<string, number>('other');

        expect(resolveNextLiveResult(firstFailure, waitingFailure)).toBe(firstFailure);
        expect(resolveNextLiveResult(firstFailure, differentFailure)).toBe(differentFailure);
        expect(resolveNextLiveResult(AsyncResult.success<number, string>(1), firstFailure)).toBe(firstFailure);
    });
});

describe('useLiveAtomValue', () => {
    let registry: AtomRegistry.AtomRegistry;

    beforeEach(() => {
        registry = AtomRegistry.make();
        resetHookHost(registry);
    });

    afterEach(() => {
        resetHookHost(registry);
        registry.dispose();
    });

    it.effect('skips re-renders on waiting transitions and structurally equal updates while committing changes in one render', () =>
        Effect.sync(() => {
            const targetAtom = Atom.make<AsyncResult.AsyncResult<{ readonly rows: ReadonlyArray<{ readonly id: number }> }>>(
                AsyncResult.success({ rows: [{ id: 1 }] })
            );
            const snapshots: Array<AsyncResult.AsyncResult<{ readonly rows: ReadonlyArray<{ readonly id: number }> }>> = [];
            const render = () => {
                hookState.renderCount += 1;
                hookState.hookIndex = 0;
                const value = useLiveAtomValue(targetAtom);
                snapshots.push(value);
                const effects = hookState.pendingEffects.splice(0);
                for (const runEffect of effects) {
                    runEffect();
                }

                return value;
            };
            hookState.scheduleRender = render;

            const initialResult = render();
            expect(hookState.renderCount).toBe(1);
            expect(AsyncResult.getOrThrow(initialResult).rows[0].id).toBe(1);
            expect(hookState.trackPendingReadCount).toBe(0);

            registry.set(targetAtom, AsyncResult.waiting(initialResult));
            expect(hookState.renderCount).toBe(1);
            expect(snapshots.at(-1)).toBe(initialResult);

            registry.set(targetAtom, AsyncResult.success({ rows: [{ id: 1 }] }));
            expect(hookState.renderCount).toBe(1);
            expect(snapshots.at(-1)).toBe(initialResult);

            registry.set(targetAtom, AsyncResult.success({ rows: [{ id: 2 }] }));
            expect(hookState.renderCount).toBe(2);
            expect(AsyncResult.getOrThrow(snapshots.at(-1) ?? AsyncResult.initial()).rows[0].id).toBe(2);
        })
    );

    it.effect('preserves previous settled result across atom switches to an initial atom and tracks pending initial reads', () =>
        Effect.sync(() => {
            const firstAtom = Atom.make<AsyncResult.AsyncResult<string>>(AsyncResult.initial(true));
            const secondAtom = Atom.make<AsyncResult.AsyncResult<string>>(AsyncResult.initial(true));
            let activeAtom = firstAtom;
            const snapshots: Array<AsyncResult.AsyncResult<string>> = [];
            const render = () => {
                hookState.renderCount += 1;
                hookState.hookIndex = 0;
                const value = useLiveAtomValue(activeAtom);
                snapshots.push(value);
                const effects = hookState.pendingEffects.splice(0);
                for (const runEffect of effects) {
                    runEffect();
                }

                return value;
            };
            hookState.scheduleRender = render;

            expect(AsyncResult.isInitial(render())).toBe(true);
            expect(hookState.trackPendingReadCount).toBe(1);

            registry.set(firstAtom, AsyncResult.success('first-settled'));
            expect(hookState.renderCount).toBe(2);
            expect(AsyncResult.getOrThrow(snapshots.at(-1) ?? AsyncResult.initial())).toBe('first-settled');

            activeAtom = secondAtom;
            const switched = render();
            expect(hookState.renderCount).toBe(3);
            expect(AsyncResult.getOrThrow(switched)).toBe('first-settled');
            expect(hookState.trackPendingReadCount).toBe(1);

            registry.set(secondAtom, AsyncResult.success('second-settled'));
            expect(hookState.renderCount).toBe(4);
            expect(AsyncResult.getOrThrow(snapshots.at(-1) ?? AsyncResult.initial())).toBe('second-settled');
        })
    );
});
