import { afterEach, beforeEach } from 'bun:test';

import { assertStoredBalancesMatchLedger, resetTestDb } from '@budgie-at/test-kit';
import * as Effect from 'effect/Effect';

import { rebuildStoredBalances, testDb, TestLayer } from './test-context';

beforeEach(() => Effect.runPromise(resetTestDb(testDb)));

afterEach(() =>
    Effect.runPromise(
        assertStoredBalancesMatchLedger(testDb).pipe(
            Effect.andThen(rebuildStoredBalances),
            Effect.andThen(assertStoredBalancesMatchLedger(testDb)),
            Effect.provide(TestLayer)
        )
    )
);
