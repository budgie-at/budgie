import { ExternalSourceEnum, PRECISION, TransactionEntityTable } from '@budgie/contracts';
import { AccountBalanceIncrementalService } from '@budgie/ledger';
import { describe, expect, it } from '@effect/vitest';
import { eq } from 'drizzle-orm';
import * as Effect from 'effect/Effect';

import { fetchAccountBalance, seed, testDb } from '../../harness';
import { buildInzhurOperationsWorkbook } from '../../harness/inzhur/build-inzhur-operations-workbook';
import { fetchBankTransactions } from '../../harness/inzhur/fetch-bank-transactions';
import { fetchBeforeExportAdjustments } from '../../harness/inzhur/fetch-before-export-adjustments';
import { fetchInzhurLedger } from '../../harness/inzhur/fetch-inzhur-ledger';
import { fetchInzhurOperationsLedger } from '../../harness/inzhur/fetch-inzhur-operations-ledger';
import { findPendingTopUps } from '../../harness/inzhur/find-pending-top-ups';
import { importInzhurBankFlow } from '../../harness/inzhur/import-inzhur-bank-flow';
import { importInzhurOperations } from '../../harness/inzhur/import-inzhur-operations';
import { TOP_UP_DESCRIPTION, WITHDRAWAL_COMMENT, WITHDRAWAL_DESCRIPTION } from '../../harness/inzhur/inzhur-bank-descriptions.constant';
import { REIT, TOP_UP_TYPE } from '../../harness/inzhur/inzhur-operation-rows.constant';
import { makeInzhurOperationsLayer } from '../../harness/inzhur/make-inzhur-operations-layer';
import { requireInzhurSetup } from '../../harness/inzhur/require-inzhur-setup';
import { seedInzhurBankAccount } from '../../harness/inzhur/seed-inzhur-bank-account';
import {
    shiftInzhurCoverageToLegacy,
    shiftInzhurEntriesToLegacy,
    shiftInzhurLedgerToLegacy
} from '../../harness/inzhur/shift-inzhur-ledger-to-legacy';

const URI = 'legacy-coverage.xlsx';
const TOP_UP_URI = 'legacy-coverage-top-up.xlsx';
const OLD_URI = 'legacy-coverage-old.xlsx';
const layer = makeInzhurOperationsLayer({
    [URI]: buildInzhurOperationsWorkbook([
        { at: '2026-07-10T10:00:00', type: TOP_UP_TYPE, debit: 1000 },
        { at: '2026-07-10T10:05:00', type: 'Купівля 100 сертифікатів', fund: REIT, credit: 1000 }
    ]),
    [TOP_UP_URI]: buildInzhurOperationsWorkbook([{ at: '2026-07-10T10:00:00', type: TOP_UP_TYPE, debit: 1000 }]),
    [OLD_URI]: buildInzhurOperationsWorkbook([{ at: '2026-01-10T10:00:00', type: 'Купівля 80 сертифікатів', fund: REIT, credit: 800 }])
});
const STATEMENT_END = '2026-07-10T07:05:00.000Z';

const seedLegacyTopUpTwin = (cashAccountId: number) =>
    Effect.gen(function* () {
        const legacySeconds = Date.parse('2026-07-10T10:00:00Z') / 1000;
        const legacy = yield* seed.bankPairIncome(
            { externalId: `inzhur:op:${legacySeconds}:TOP_UP:-:${1000 * PRECISION}:0`, operatedAt: new Date('2026-07-10T10:00:00Z') },
            { accountId: cashAccountId, amount: 1000 * PRECISION }
        );

        yield* testDb
            .update(TransactionEntityTable)
            .set({ externalSource: ExternalSourceEnum.INZHUR })
            .where(eq(TransactionEntityTable.id, legacy.id));
        yield* Effect.flatMap(AccountBalanceIncrementalService, service => service.updateBalancesByAccountIds([cashAccountId]));
    });

describe('inzhur/legacy-coverage', () => {
    it.effect('re-importing a shifted statement does not invent an opening adjustment from a later bank withdrawal', () =>
        Effect.gen(function* () {
            const bankAccount = yield* seedInzhurBankAccount;
            yield* importInzhurOperations(URI);
            yield* shiftInzhurLedgerToLegacy;
            yield* shiftInzhurCoverageToLegacy;
            yield* importInzhurBankFlow(bankAccount.id, 'post-withdrawal', WITHDRAWAL_DESCRIPTION, 200, new Date('2026-07-10T08:00:00Z'), {
                comment: WITHDRAWAL_COMMENT
            });

            yield* importInzhurOperations(URI);

            const { cashSync, cashAccount } = yield* requireInzhurSetup();
            expect(cashSync.forwardSyncedAt?.toISOString()).toBe(STATEMENT_END);
            expect(yield* fetchBeforeExportAdjustments).toHaveLength(0);
            expect(yield* fetchAccountBalance(cashAccount.id)).toBe(-200 * PRECISION);
        }).pipe(Effect.provide(layer))
    );

    it.effect('re-importing a shifted statement keeps a later bank top-up pending', () =>
        Effect.gen(function* () {
            const bankAccount = yield* seedInzhurBankAccount;
            yield* importInzhurOperations(URI);
            yield* shiftInzhurLedgerToLegacy;
            yield* shiftInzhurCoverageToLegacy;
            yield* importInzhurBankFlow(bankAccount.id, 'post-topup', TOP_UP_DESCRIPTION, -500, new Date('2026-07-10T08:30:00Z'));

            yield* importInzhurOperations(URI);

            expect(yield* findPendingTopUps).toHaveLength(1);
        }).pipe(Effect.provide(layer))
    );

    it.effect('drops a legacy row whose converted twin was already imported by another device', () =>
        Effect.gen(function* () {
            yield* importInzhurOperations(TOP_UP_URI);
            const [twin] = yield* fetchInzhurOperationsLedger;
            const { cashAccount } = yield* requireInzhurSetup();
            yield* seedLegacyTopUpTwin(cashAccount.id);
            yield* importInzhurOperations(TOP_UP_URI);

            expect((yield* fetchInzhurOperationsLedger).map(({ id }) => id)).toEqual([twin.id]);
            expect(yield* fetchAccountBalance(cashAccount.id)).toBe(1000 * PRECISION);
            expect(yield* fetchInzhurLedger).toHaveLength(1);
        }).pipe(Effect.provide(layer))
    );

    it.effect('keeps coverage at the converted twin time when every legacy row is a duplicate', () =>
        Effect.gen(function* () {
            yield* importInzhurOperations(TOP_UP_URI);
            yield* shiftInzhurCoverageToLegacy;
            const bank = yield* seedInzhurBankAccount;
            yield* importInzhurBankFlow(bank.id, 'later', TOP_UP_DESCRIPTION, -500, new Date('2026-07-10T08:30:00Z'));
            const { cashAccount } = yield* requireInzhurSetup();
            yield* seedLegacyTopUpTwin(cashAccount.id);
            yield* importInzhurOperations(TOP_UP_URI);

            expect.soft((yield* requireInzhurSetup()).cashSync.forwardSyncedAt?.toISOString()).toBe('2026-07-10T07:00:00.000Z');
            expect(yield* findPendingTopUps).toHaveLength(1);
        }).pipe(Effect.provide(layer))
    );

    it.effect('keeps a paired bank transfer over a standalone twin', () =>
        Effect.gen(function* () {
            const bank = yield* seedInzhurBankAccount;
            yield* importInzhurBankFlow(bank.id, 'real', TOP_UP_DESCRIPTION, -1000, new Date('2026-07-10T07:00:00Z'));
            yield* importInzhurOperations(TOP_UP_URI);
            yield* shiftInzhurEntriesToLegacy;
            const [transfer] = yield* fetchBankTransactions;
            const hide = (deletedAt: Date | null) =>
                testDb.update(TransactionEntityTable).set({ deletedAt }).where(eq(TransactionEntityTable.id, transfer.id));
            yield* hide(new Date());
            yield* importInzhurOperations(TOP_UP_URI);
            const { cashAccount } = yield* requireInzhurSetup();
            yield* hide(null);
            yield* Effect.flatMap(AccountBalanceIncrementalService, service =>
                service.updateBalancesByAccountIds([bank.id, cashAccount.id])
            );
            expect(yield* fetchAccountBalance(bank.id)).toBe(-1000 * PRECISION);
            expect(yield* fetchInzhurOperationsLedger).toHaveLength(1);

            yield* importInzhurOperations(TOP_UP_URI);

            expect(yield* fetchAccountBalance(bank.id)).toBe(-1000 * PRECISION);
            expect(yield* fetchBankTransactions).toHaveLength(1);
        }).pipe(Effect.provide(layer))
    );

    it.effect('takes coverage end from the statement time of a converted bank-paired operation', () =>
        Effect.gen(function* () {
            const bank = yield* seedInzhurBankAccount;
            yield* importInzhurOperations(OLD_URI);
            yield* importInzhurBankFlow(bank.id, 'real', TOP_UP_DESCRIPTION, -1000, new Date('2026-07-10T08:00:00Z'));
            yield* importInzhurOperations(TOP_UP_URI);
            expect((yield* requireInzhurSetup()).cashSync.forwardSyncedAt?.toISOString()).toBe('2026-07-10T07:00:00.000Z');

            yield* shiftInzhurLedgerToLegacy;
            yield* importInzhurOperations(OLD_URI);

            expect((yield* requireInzhurSetup()).cashSync.forwardSyncedAt?.toISOString()).toBe('2026-07-10T07:00:00.000Z');
        }).pipe(Effect.provide(layer))
    );
});
