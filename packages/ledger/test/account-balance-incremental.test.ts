import { assertStoredBalancesMatchLedger } from '@budgie-at/test-kit';
import { AccountBalanceRepository, AccountTypeEnum, convertToMicroUnits, Db } from '@budgie/contracts';
import { describe, expect, it } from '@effect/vitest';
import { millisecondsInSecond } from 'date-fns/constants';
import * as Effect from 'effect/Effect';

import { AccountBalanceIncrementalService } from '../src/account/service/account-balance-incremental.service';

import { seed, TestLayer } from './ledger-test-layer';

const BACKDATED_AT = new Date('2025-01-01T00:00:00.000Z');
const BACKDATED_SECONDS = Math.floor(BACKDATED_AT.getTime() / millisecondsInSecond);
const OPERATED_AT = new Date('2025-01-01T12:00:00.000Z');
const EXPENSE_AMOUNT = convertToMicroUnits(100);

const seedBackdatedExpense = Effect.fn(function* () {
    const accountBalanceIncrementalService = yield* AccountBalanceIncrementalService;
    const testSeedService = yield* seed;
    const account = yield* testSeedService.account({ type: AccountTypeEnum.BANK });
    const transaction = yield* testSeedService.manualExpense({
        accountId: account.id,
        amount: EXPENSE_AMOUNT,
        operatedAt: OPERATED_AT
    });

    yield* accountBalanceIncrementalService.updateAllBalances(false);
    yield* Db.query(db =>
        db.$client.unsafe('UPDATE transaction_entries SET created_at = ? WHERE account_id = ?', [BACKDATED_SECONDS, account.id])
    );
    yield* Db.query(db =>
        db.$client.unsafe('UPDATE account_balances SET updated_at = ? WHERE account_id = ?', [BACKDATED_SECONDS, account.id])
    );

    return { account, transaction, accountBalanceIncrementalService, testSeedService };
});

const readBalances = Effect.fn(function* (accountId: number) {
    const accountBalanceRepository = yield* AccountBalanceRepository;
    const [storedBalance] = yield* accountBalanceRepository.getByAccountIds([accountId]);
    const [resolvedBalance] = yield* accountBalanceRepository.getByAccountId(accountId);

    return { storedBalance, resolvedBalance };
});

describe('AccountBalanceIncrementalService', () => {
    it.effect('skips rewriting account_balances when balances and entry watermarks are unchanged', () =>
        Effect.gen(function* () {
            const { account, accountBalanceIncrementalService } = yield* seedBackdatedExpense();

            yield* accountBalanceIncrementalService.updateAllBalances(false);

            const { storedBalance, resolvedBalance } = yield* readBalances(account.id);

            expect(storedBalance.updatedAt.getTime()).toBe(BACKDATED_AT.getTime());
            expect(resolvedBalance.balance).toBe(-EXPENSE_AMOUNT);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('advances updatedAt when a newer entry yields the same net balance so live reads do not double count', () =>
        Effect.gen(function* () {
            const { account, transaction, accountBalanceIncrementalService, testSeedService } = yield* seedBackdatedExpense();

            const deletedAtSeconds = Math.floor(Date.now() / millisecondsInSecond);
            yield* Db.query(db =>
                db.$client.unsafe('UPDATE transaction_entries SET deleted_at = ? WHERE transaction_id = ?', [
                    deletedAtSeconds,
                    transaction.id
                ])
            );
            yield* Db.query(db =>
                db.$client.unsafe('UPDATE transactions SET deleted_at = ? WHERE id = ?', [deletedAtSeconds, transaction.id])
            );

            yield* testSeedService.manualExpense({
                accountId: account.id,
                amount: EXPENSE_AMOUNT,
                operatedAt: OPERATED_AT
            });

            yield* accountBalanceIncrementalService.updateAllBalances(false);

            const { storedBalance, resolvedBalance } = yield* readBalances(account.id);

            expect(storedBalance.updatedAt.getTime()).toBeGreaterThan(BACKDATED_AT.getTime());
            expect(resolvedBalance.balance).toBe(-EXPENSE_AMOUNT);
            yield* assertStoredBalancesMatchLedger(yield* Db);
        }).pipe(Effect.provide(TestLayer))
    );
});
