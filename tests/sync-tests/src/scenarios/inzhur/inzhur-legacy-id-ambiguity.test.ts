import { PRECISION } from '@budgie/contracts';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import { parseInzhurOperationExternalId } from '../../../../../packages/sync/src/inzhur/utils/parse-inzhur-operation-external-id.util';
import { fetchAccountBalance } from '../../harness';
import { buildInzhurOperationsWorkbook } from '../../harness/inzhur/build-inzhur-operations-workbook';
import { fetchBankTransactions } from '../../harness/inzhur/fetch-bank-transactions';
import { fetchBeforeExportAdjustments } from '../../harness/inzhur/fetch-before-export-adjustments';
import { fetchInzhurEntryExternalIds } from '../../harness/inzhur/fetch-inzhur-entry-external-ids';
import { fetchInzhurLedger } from '../../harness/inzhur/fetch-inzhur-ledger';
import { fetchInzhurOperationsLedger } from '../../harness/inzhur/fetch-inzhur-operations-ledger';
import { importInzhurBankFlow } from '../../harness/inzhur/import-inzhur-bank-flow';
import { importInzhurOperations } from '../../harness/inzhur/import-inzhur-operations';
import { WITHDRAWAL_COMMENT, WITHDRAWAL_DESCRIPTION } from '../../harness/inzhur/inzhur-bank-descriptions.constant';
import { DIVIDEND_TYPE, REIT, TOP_UP_TYPE, WITHDRAWAL_TYPE } from '../../harness/inzhur/inzhur-operation-rows.constant';
import { makeInzhurOperationsLayer } from '../../harness/inzhur/make-inzhur-operations-layer';
import { requireInzhurSetup } from '../../harness/inzhur/require-inzhur-setup';
import { seedInzhurBankAccount } from '../../harness/inzhur/seed-inzhur-bank-account';
import {
    shiftInzhurCoverageToLegacy,
    shiftInzhurEntriesToLegacy,
    shiftInzhurLedgerToLegacy
} from '../../harness/inzhur/shift-inzhur-ledger-to-legacy';

const FULL_URI = 'ambiguity-full.xlsx';
const ONLY_EARLY_URI = 'ambiguity-early.xlsx';
const ONLY_LATE_URI = 'ambiguity-late.xlsx';
const LEGACY_PARTIAL_URI = 'ambiguity-legacy-partial.xlsx';
const BANK_PAIRED_URI = 'ambiguity-bank-paired.xlsx';
const OTHER_DAY_URI = 'ambiguity-other-day.xlsx';
const BASE_ROWS = [
    { at: '2026-07-01T10:00:00', type: TOP_UP_TYPE, debit: 1000 },
    { at: '2026-07-01T10:05:00', type: 'Купівля 80 сертифікатів', fund: REIT, credit: 800 }
];
const EARLY_DIVIDEND = { at: '2026-07-10T10:00:00', type: DIVIDEND_TYPE, fund: REIT, debit: 50 };
const LATE_DIVIDEND = { at: '2026-07-10T13:00:00', type: DIVIDEND_TYPE, fund: REIT, debit: 50 };

const layer = makeInzhurOperationsLayer({
    [FULL_URI]: buildInzhurOperationsWorkbook([...BASE_ROWS, EARLY_DIVIDEND, LATE_DIVIDEND]),
    [ONLY_EARLY_URI]: buildInzhurOperationsWorkbook([EARLY_DIVIDEND]),
    [ONLY_LATE_URI]: buildInzhurOperationsWorkbook([...BASE_ROWS, LATE_DIVIDEND]),
    [LEGACY_PARTIAL_URI]: buildInzhurOperationsWorkbook([
        { at: '2026-01-10T10:00:00', type: 'Купівля 80 сертифікатів', fund: REIT, credit: 800 }
    ]),
    [BANK_PAIRED_URI]: buildInzhurOperationsWorkbook([{ at: '2026-01-10T10:00:00', type: WITHDRAWAL_TYPE, credit: 100 }]),
    [OTHER_DAY_URI]: buildInzhurOperationsWorkbook([{ at: '2026-07-20T10:00:00', type: DIVIDEND_TYPE, fund: REIT, debit: 70 }])
});

const dividendTimes = Effect.map(fetchInzhurOperationsLedger, ledger =>
    ledger
        .filter(({ title }) => title.endsWith('dividends'))
        .map(({ operatedAt }) => operatedAt.toISOString())
        .sort()
);

describe('inzhur/legacy-id-ambiguity', () => {
    it('parses both prefixes to the same real instant', () => {
        const legacySeconds = Date.parse('2026-07-10T10:00:00Z') / 1000;
        const correctSeconds = Date.parse('2026-07-10T07:00:00Z') / 1000;

        expect(parseInzhurOperationExternalId(`inzhur:op:${legacySeconds}:DIVIDEND:fund:50000000:0`)?.occurredAt).toEqual(
            parseInzhurOperationExternalId(`inzhur:op2:${correctSeconds}:DIVIDEND:fund:50000000:0`)?.occurredAt
        );
    });

    it.effect('converts overlapping legacy chains of equal dividends without duplicating them', () =>
        Effect.gen(function* () {
            yield* importInzhurOperations(FULL_URI);

            const expected = yield* fetchInzhurLedger;
            const { cashAccount } = yield* requireInzhurSetup();
            const balance = yield* fetchAccountBalance(cashAccount.id);

            yield* shiftInzhurLedgerToLegacy;
            yield* importInzhurOperations(FULL_URI);

            expect(yield* dividendTimes).toEqual(['2026-07-10T07:00:00.000Z', '2026-07-10T10:00:00.000Z']);
            expect(yield* fetchInzhurLedger).toEqual(expected);
            expect(yield* fetchAccountBalance(cashAccount.id)).toBe(balance);
        }).pipe(Effect.provide(layer))
    );

    it.effect('never renames a correctly imported dividend into another operation that shares its legacy encoding', () =>
        Effect.gen(function* () {
            yield* importInzhurOperations(ONLY_LATE_URI);
            yield* importInzhurOperations(ONLY_EARLY_URI);

            expect(yield* dividendTimes).toEqual(['2026-07-10T07:00:00.000Z', '2026-07-10T10:00:00.000Z']);
        }).pipe(Effect.provide(layer))
    );

    it.effect('converts legacy rows that are absent from the re-imported statement', () =>
        Effect.gen(function* () {
            yield* importInzhurOperations(FULL_URI);
            yield* shiftInzhurLedgerToLegacy;

            expect(yield* dividendTimes).toEqual(['2026-07-10T10:00:00.000Z', '2026-07-10T13:00:00.000Z']);

            yield* importInzhurOperations(OTHER_DAY_URI);

            expect(yield* dividendTimes).toEqual(['2026-07-10T07:00:00.000Z', '2026-07-10T10:00:00.000Z', '2026-07-20T07:00:00.000Z']);
        }).pipe(Effect.provide(layer))
    );

    it.effect('is idempotent and leaves no legacy ids behind', () =>
        Effect.gen(function* () {
            yield* importInzhurOperations(FULL_URI);
            yield* shiftInzhurLedgerToLegacy;
            yield* importInzhurOperations(FULL_URI);

            const converted = yield* fetchInzhurLedger;
            const entryIds = yield* fetchInzhurEntryExternalIds;

            yield* importInzhurOperations(FULL_URI);

            expect(yield* fetchInzhurLedger).toEqual(converted);
            expect(yield* fetchInzhurEntryExternalIds).toEqual(entryIds);
            expect(entryIds.every(externalId => externalId.startsWith('inzhur:op2:'))).toBe(true);
            expect(converted.some(({ externalId }) => externalId?.startsWith('inzhur:op:'))).toBe(false);
        }).pipe(Effect.provide(layer))
    );

    it.effect('moves the cash floor before a corrected legacy purchase when a later partial statement is imported', () =>
        Effect.gen(function* () {
            yield* importInzhurOperations(LEGACY_PARTIAL_URI);
            yield* shiftInzhurLedgerToLegacy;
            yield* shiftInzhurCoverageToLegacy;

            const [legacyAdjustment] = yield* fetchBeforeExportAdjustments;

            expect(legacyAdjustment.operatedAt.toISOString()).toBe('2026-01-10T09:59:59.000Z');

            yield* importInzhurOperations(OTHER_DAY_URI);

            const { cashAccount } = yield* requireInzhurSetup();
            const [adjustment] = yield* fetchBeforeExportAdjustments;
            const [purchase] = (yield* fetchInzhurOperationsLedger).filter(({ title }) => title.startsWith('Bought'));

            expect(purchase.operatedAt.toISOString()).toBe('2026-01-10T08:00:00.000Z');
            expect(adjustment.operatedAt.toISOString()).toBe('2026-01-10T07:59:59.000Z');
            expect(adjustment.operatedAt.getTime()).toBeLessThan(purchase.operatedAt.getTime());
            expect(yield* fetchAccountBalance(cashAccount.id)).toBe(70 * PRECISION);
        }).pipe(Effect.provide(layer))
    );

    it.effect('moves the cash floor before a bank-paired legacy operation that carries its id only on the cash entry', () =>
        Effect.gen(function* () {
            const bankAccount = yield* seedInzhurBankAccount;
            const bankAt = new Date('2026-01-10T08:10:00.000Z');

            yield* importInzhurBankFlow(bankAccount.id, 'paired-withdrawal', WITHDRAWAL_DESCRIPTION, 100, bankAt, {
                comment: WITHDRAWAL_COMMENT
            });
            yield* importInzhurOperations(BANK_PAIRED_URI);
            yield* shiftInzhurEntriesToLegacy;
            yield* shiftInzhurCoverageToLegacy;

            const [legacyAdjustment] = yield* fetchBeforeExportAdjustments;

            expect(yield* fetchInzhurOperationsLedger).toEqual([]);
            expect(legacyAdjustment.operatedAt.toISOString()).toBe('2026-01-10T09:59:59.000Z');

            yield* importInzhurOperations(OTHER_DAY_URI);

            const [adjustment] = yield* fetchBeforeExportAdjustments;
            const [bankTransfer] = yield* fetchBankTransactions;

            expect(adjustment.operatedAt.toISOString()).toBe('2026-01-10T07:59:59.000Z');
            expect(bankTransfer.operatedAt).toEqual(bankAt);
        }).pipe(Effect.provide(layer))
    );
});
