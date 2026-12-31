import { TestSeedService, makeTestDbLayer } from '@budgie-at/test-kit';
import { BudgetRepository } from '@budgie/budget';
import { HouseholdShareService, HouseholdShareStateEnum } from '@budgie/cloud-sync';
import { AccountRepository, Db, HOUSEHOLD_SYNC_ZONE, PERSONAL_SYNC_ZONE, TransactionRepository } from '@budgie/contracts';
import { TransactionService } from '@budgie/ledger';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { OPERATED_AT, queryRows, testDb } from '../../harness';
import { testShareServiceLayer } from '../../harness/cloud/share-harness';
import { seedFamilyBudget } from '../../harness/seed/seed-family-budget';

const FAMILY_ZONE = 'family-member';
const ZONES = [PERSONAL_SYNC_ZONE, HOUSEHOLD_SYNC_ZONE, FAMILY_ZONE] as const;

const layer = Layer.mergeAll(
    testShareServiceLayer,
    AccountRepository.layer,
    BudgetRepository.layer,
    TransactionRepository.layer,
    TransactionService.layer
);

const seedRows = (syncZone: string) =>
    Effect.gen(function* () {
        const seed = new TestSeedService(testDb);
        const account = yield* seed.account({ title: syncZone, syncZone, isActive: false });
        const expense = yield* seed.manualExpense({
            accountId: account.id,
            amount: 5_000_000,
            operatedAt: OPERATED_AT,
            title: syncZone,
            categoryId: null
        });

        yield* testDb.$client.unsafe('UPDATE transactions SET sync_zone = ? WHERE id = ?', [syncZone, expense.id]);
        yield* testDb.$client.unsafe('UPDATE transaction_entries SET sync_zone = ? WHERE transaction_id = ?', [syncZone, expense.id]);

        return { syncZone, accountId: account.id, transactionId: expense.id };
    });

describe('cloud-sync/family-view-only', () => {
    it.layer(makeTestDbLayer(null), { excludeTestServices: true })('rows of another family member', it => {
        it.effect('can only be viewed, while personal and household rows stay as they were', () =>
            Effect.gen(function* () {
                const [personal, household, family] = yield* Effect.forEach(ZONES, seedRows);
                const share = yield* HouseholdShareService;
                const accounts = yield* AccountRepository;
                const transactions = yield* TransactionRepository;
                const { id: budgetId } = yield* seedFamilyBudget;

                yield* testDb.$client.unsafe('UPDATE budgets SET sync_zone = ? WHERE id = ?', [FAMILY_ZONE, budgetId]);

                const statuses = yield* Effect.forEach([personal, household, family], ({ accountId }) =>
                    share.findAccountShareStatus(accountId)
                );
                const readOnly = yield* Effect.forEach([personal, household, family], ({ transactionId }) =>
                    transactions.isForeignTransferLeg(transactionId)
                );

                expect(statuses.map(({ state }) => state)).toEqual([
                    HouseholdShareStateEnum.PRIVATE,
                    HouseholdShareStateEnum.SHARED_BY_OTHER,
                    HouseholdShareStateEnum.SHARED_BY_OTHER
                ]);
                expect((yield* share.findBudgetShareStatus(budgetId)).state).toBe(HouseholdShareStateEnum.SHARED_BY_OTHER);
                expect(readOnly).toEqual([false, false, true]);
                expect((yield* accounts.getAllInactive).map(({ title }) => title).sort()).toEqual([
                    HOUSEHOLD_SYNC_ZONE,
                    PERSONAL_SYNC_ZONE
                ]);

                const transactionService = yield* TransactionService;

                yield* transactionService.deleteById(family.transactionId);

                expect(yield* queryRows(testDb, 'SELECT title FROM transactions WHERE deleted_at IS NULL ORDER BY title')).toEqual(
                    [FAMILY_ZONE, HOUSEHOLD_SYNC_ZONE, PERSONAL_SYNC_ZONE].map(title => ({ title }))
                );
            }).pipe(Effect.provide(layer), Effect.provideService(Db, testDb))
        );
    });
});
