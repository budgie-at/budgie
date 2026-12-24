import { AccountEntityTable } from '@budgie/contracts';
import { afterEach, describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as AsyncResult from 'effect/reactivity/AsyncResult';
import * as Atom from 'effect/reactivity/Atom';
import { vi } from 'vitest';

vi.mock('../src/@generic/runtime/app.runtime', async () => {
    const LayerModule = await import('effect/Layer');
    const AtomModule = await import('effect/reactivity/Atom');
    const runtime = AtomModule.context({ memoMap: LayerModule.makeMemoMapUnsafe() })(LayerModule.empty);

    return { appAtomRuntime: runtime };
});

import { appAtomRegistry } from '../src/@generic/constant/app-atom-registry.constant';
import { databaseQueryAtom } from '../src/@generic/utils/database-query-atom.util';

describe('databaseQueryAtom', () => {
    afterEach(() => {
        vi.useRealTimers();
    });

    it.effect('sets a 30s idleTTL so cached query results survive transient unmounts and dispose after 30s', () =>
        Effect.sync(() => {
            vi.useFakeTimers();

            let readCount = 0;
            const queryAtom = databaseQueryAtom(
                [AccountEntityTable],
                Effect.sync(() => {
                    readCount += 1;

                    return readCount;
                })
            );

            expect(queryAtom.idleTTL).toBe(30_000);

            const unmountFirst = appAtomRegistry.mount(queryAtom);
            expect(AsyncResult.getOrThrow(appAtomRegistry.get(queryAtom))).toBe(1);
            expect(readCount).toBe(1);

            unmountFirst();
            vi.advanceTimersByTime(29_000);

            const unmountSecond = appAtomRegistry.mount(queryAtom);
            expect(AsyncResult.getOrThrow(appAtomRegistry.get(queryAtom))).toBe(1);
            expect(readCount).toBe(1);

            unmountSecond();
            vi.advanceTimersByTime(31_000);

            const unmountThird = appAtomRegistry.mount(queryAtom);
            expect(AsyncResult.getOrThrow(appAtomRegistry.get(queryAtom))).toBe(2);
            expect(readCount).toBe(2);

            unmountThird();
            vi.advanceTimersByTime(31_000);
        })
    );

    it.effect('keeps appAtomRegistry default 0ms idleTTL so writable UI atoms reset on unmount', () =>
        Effect.sync(() => {
            vi.useFakeTimers();

            const draftAtom = Atom.make('initial');
            const unmount = appAtomRegistry.mount(draftAtom);
            appAtomRegistry.set(draftAtom, 'edited');
            expect(appAtomRegistry.get(draftAtom)).toBe('edited');

            unmount();
            vi.advanceTimersByTime(1);

            expect(appAtomRegistry.get(draftAtom)).toBe('initial');
        })
    );
});
