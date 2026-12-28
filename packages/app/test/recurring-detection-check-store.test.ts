import { vi } from 'bun:test';

import { RecurringDetectionCheckStore } from '@budgie/recurring';
import { beforeEach, describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Exit from 'effect/Exit';

import { recurringDetectionCheckStoreLayer } from '../src/recurring/layer/recurring-detection-check-store.layer';

const storageState = vi.hoisted(() => ({ isBroken: false, data: new Map<string, string>() }));

vi.mock('@op-engineering/op-sqlite', () => ({
    Storage: class {
        constructor() {
            if (storageState.isBroken) {
                throw new Error('storage cannot be opened');
            }
        }

        getItem(key: string) {
            return Promise.resolve(storageState.data.get(key));
        }

        setItem(key: string, value: string) {
            storageState.data.set(key, value);

            return Promise.resolve();
        }

        closeSync() {
            return undefined;
        }
    }
}));

describe('recurring detection check store', () => {
    beforeEach(() => {
        storageState.isBroken = false;
        storageState.data.clear();
    });

    it.effect('keeps the check between launches', () =>
        Effect.gen(function* () {
            const readCheck = Effect.flatMap(RecurringDetectionCheckStore, store => store.read).pipe(
                Effect.provide(recurringDetectionCheckStoreLayer)
            );

            expect(yield* readCheck).toBeNull();
            yield* Effect.flatMap(RecurringDetectionCheckStore, store => store.save('12:abc')).pipe(
                Effect.provide(recurringDetectionCheckStoreLayer)
            );
            expect(yield* readCheck).toBe('12:abc');
        })
    );

    it.effect('ends as a failure when the storage cannot be opened', () =>
        Effect.gen(function* () {
            storageState.isBroken = true;
            const store = yield* RecurringDetectionCheckStore;

            expect(Exit.isFailure(yield* Effect.exit(store.read))).toBe(true);
            expect(Exit.isFailure(yield* Effect.exit(store.save('12:abc')))).toBe(true);
        }).pipe(Effect.provide(recurringDetectionCheckStoreLayer))
    );
});
