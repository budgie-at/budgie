import { TransactionEntityTable, TransactionEntryEntityTable } from '@budgie/contracts';
import { describe, expect, it } from '@effect/vitest';
import { eq } from 'drizzle-orm';
import * as Effect from 'effect/Effect';

import { kyivWallClockToEpochMilliseconds } from '../../../../../packages/sync/src/core/utils/kyiv-wall-clock-to-epoch-milliseconds.util';
import { getKyivDayStart } from '../../../../../packages/sync/src/inzhur/utils/get-kyiv-day-start.util';
import { toLegacyShiftedInzhurExternalId } from '../../../../../packages/sync/src/inzhur/utils/to-legacy-shifted-inzhur-external-id.util';
import { fetchAccountBalance } from '../../harness';
import { buildInzhurOperationsWorkbook } from '../../harness/inzhur/build-inzhur-operations-workbook';
import { fetchInzhurLedger } from '../../harness/inzhur/fetch-inzhur-ledger';
import { fetchInzhurOperationsLedger } from '../../harness/inzhur/fetch-inzhur-operations-ledger';
import { importInzhurOperations } from '../../harness/inzhur/import-inzhur-operations';
import { REIT, TOP_UP_TYPE } from '../../harness/inzhur/inzhur-operation-rows.constant';
import { makeInzhurOperationsLayer } from '../../harness/inzhur/make-inzhur-operations-layer';
import { requireInzhurSetup } from '../../harness/inzhur/require-inzhur-setup';
import { testDb } from '../../harness/scenario/test-db';

const URI = 'kyiv-time.xlsx';
const WINTER_AT = '2026-01-10T10:00:00';
const SUMMER_AT = '2026-07-10T10:00:00';

const layer = makeInzhurOperationsLayer({
    [URI]: buildInzhurOperationsWorkbook([
        { at: WINTER_AT, type: TOP_UP_TYPE, debit: 1000 },
        { at: '2026-01-10T10:05:00', type: 'Купівля 80 сертифікатів', fund: REIT, credit: 800 },
        { at: SUMMER_AT, type: TOP_UP_TYPE, debit: 500 },
        { at: '2026-07-10T10:05:00', type: 'Купівля 10 сертифікатів', fund: REIT, credit: 100 }
    ])
});

const shiftLedgerToLegacy = Effect.gen(function* () {
    const ledger = yield* fetchInzhurLedger;

    for (const transaction of ledger.filter(({ externalId }) => externalId?.startsWith('inzhur:op:'))) {
        const legacyId = toLegacyShiftedInzhurExternalId(transaction.externalId ?? '');
        const shiftMilliseconds = Number(legacyId.split(':')[2]) * 1000 - transaction.operatedAt.getTime();

        yield* testDb
            .update(TransactionEntityTable)
            .set({ externalId: legacyId, operatedAt: new Date(transaction.operatedAt.getTime() + shiftMilliseconds) })
            .where(eq(TransactionEntityTable.id, transaction.id));
        yield* testDb
            .update(TransactionEntryEntityTable)
            .set({ externalId: legacyId })
            .where(eq(TransactionEntryEntityTable.transactionId, transaction.id));
    }
});

describe('inzhur/kyiv-time', () => {
    it('converts Kyiv wall-clock time to UTC without Intl named-zone offsets', () => {
        expect(new Date(kyivWallClockToEpochMilliseconds(Date.parse('2026-01-10T10:00:00Z'))).toISOString()).toBe(
            '2026-01-10T08:00:00.000Z'
        );
        expect(new Date(kyivWallClockToEpochMilliseconds(Date.parse('2026-07-10T10:00:00Z'))).toISOString()).toBe(
            '2026-07-10T07:00:00.000Z'
        );
        expect(new Date(kyivWallClockToEpochMilliseconds(Date.parse('2026-03-29T02:59:59Z'))).toISOString()).toBe(
            '2026-03-29T00:59:59.000Z'
        );
        expect(new Date(kyivWallClockToEpochMilliseconds(Date.parse('2026-03-29T04:00:00Z'))).toISOString()).toBe(
            '2026-03-29T01:00:00.000Z'
        );
        expect(new Date(kyivWallClockToEpochMilliseconds(Date.parse('2026-10-25T03:30:00Z'))).toISOString()).toBe(
            '2026-10-25T00:30:00.000Z'
        );
        expect(new Date(kyivWallClockToEpochMilliseconds(Date.parse('2026-10-25T05:00:00Z'))).toISOString()).toBe(
            '2026-10-25T03:00:00.000Z'
        );
        expect(getKyivDayStart('2026-07-10').toISOString()).toBe('2026-07-09T21:00:00.000Z');
        expect(getKyivDayStart('2026-01-10', 1).toISOString()).toBe('2026-01-10T22:00:00.000Z');
    });

    it.effect('stores operations at their real Kyiv instant', () =>
        Effect.gen(function* () {
            yield* importInzhurOperations(URI);

            const times = (yield* fetchInzhurOperationsLedger).map(({ operatedAt }) => operatedAt.toISOString()).sort();

            expect(times).toEqual([
                '2026-01-10T08:00:00.000Z',
                '2026-01-10T08:05:00.000Z',
                '2026-07-10T07:00:00.000Z',
                '2026-07-10T07:05:00.000Z'
            ]);
        }).pipe(Effect.provide(layer))
    );

    it.effect('corrects rows stored with shifted legacy ids and times on re-import without duplicating them', () =>
        Effect.gen(function* () {
            yield* importInzhurOperations(URI);

            const expected = yield* fetchInzhurLedger;
            const { cashAccount } = yield* requireInzhurSetup();
            const balance = yield* fetchAccountBalance(cashAccount.id);

            yield* shiftLedgerToLegacy;

            const shifted = yield* fetchInzhurOperationsLedger;

            expect(shifted.map(({ operatedAt }) => operatedAt.toISOString()).sort()).toEqual([
                '2026-01-10T10:00:00.000Z',
                '2026-01-10T10:05:00.000Z',
                '2026-07-10T10:00:00.000Z',
                '2026-07-10T10:05:00.000Z'
            ]);

            yield* importInzhurOperations(URI);

            expect(yield* fetchInzhurLedger).toEqual(expected);
            expect(yield* fetchAccountBalance(cashAccount.id)).toBe(balance);

            yield* importInzhurOperations(URI);

            expect(yield* fetchInzhurLedger).toEqual(expected);
        }).pipe(Effect.provide(layer))
    );

    it.effect('never shifts rows that already carry the correct id', () =>
        Effect.gen(function* () {
            yield* importInzhurOperations(URI);

            const expected = yield* fetchInzhurLedger;

            yield* importInzhurOperations(URI);

            expect(yield* fetchInzhurLedger).toEqual(expected);
        }).pipe(Effect.provide(layer))
    );
});
