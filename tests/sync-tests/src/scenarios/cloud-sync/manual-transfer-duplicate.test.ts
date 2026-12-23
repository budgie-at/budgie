import { makeTestDbLayer, TestSeedService } from '@budgie-at/test-kit';
import { AccountBalanceRepository, Db } from '@budgie/contracts';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import {
    bootstrapDevices,
    expectBalancesConverged,
    OPERATED_AT,
    pullDevice,
    pushDevice,
    reapplyAutomation,
    reapplyOnBoth,
    refreshAndSettle,
    syncIdsOf,
    testDb
} from '../../harness';

import type { DB } from '@budgie/contracts';

const AMOUNT = 10_000_000;

const readAccounts = (database: DB) =>
    database.$client.unsafe<{ readonly id: number }>(
        `SELECT id FROM accounts WHERE external_id IN ('mono-from', 'mono-to') ORDER BY external_id`
    );

const readBalances = (database: DB) =>
    Effect.gen(function* () {
        const accounts = yield* readAccounts(database);
        const accountBalanceRepository = yield* AccountBalanceRepository;
        const balances = yield* accountBalanceRepository.getLedgerBalances(accounts.map(({ id }) => id));

        return accounts.map(({ id }) => balances.get(id) ?? 0);
    }).pipe(Effect.provide(AccountBalanceRepository.layer), Effect.provideService(Db, database));

const seedBankRow = (database: DB, type: 'expense' | 'income') =>
    Effect.gen(function* () {
        const seed = new TestSeedService(database);
        const [from, to] = yield* readAccounts(database);
        const [{ id: mccCategoryId }] = yield* database.$client.unsafe<{ readonly id: number }>(
            `SELECT id FROM mcc_categories WHERE mcc = '4829'`
        );
        const transaction = { externalId: type, operatedAt: new Date(OPERATED_AT.getTime() + 4000) };

        yield* type === 'expense'
            ? seed.bankPairExpense(transaction, { accountId: from.id, amount: AMOUNT, mccCategoryId })
            : seed.bankPairIncome(transaction, { accountId: to.id, amount: AMOUNT, mccCategoryId });
    });

const seedManualTransferOnBoth = Effect.gen(function* () {
    const { cloud, deviceB } = yield* bootstrapDevices(seed => seed.accountPair());
    const [from, to] = yield* readAccounts(testDb);

    yield* new TestSeedService(testDb).directTransfer({
        exchangeRate: 1,
        operatedAt: OPERATED_AT,
        sourceAccountId: from.id,
        sourceAmount: AMOUNT,
        sourceEntryExchangeRate: 1,
        targetAccountId: to.id,
        targetAmount: AMOUNT,
        toIban: null
    });
    yield* pushDevice(testDb, cloud);
    yield* pullDevice(deviceB, cloud, 'device-b');

    return { cloud, deviceB };
});

describe('cloud-sync/manual-transfer-duplicate', () => {
    it.effect.each([
        { arrivals: [['expense', 'income']], merging: 'one device' },
        { arrivals: [['expense', 'income']], merging: 'both devices' },
        { arrivals: [['expense'], ['income']], merging: 'one device' },
        { arrivals: [['expense'], ['income']], merging: 'both devices' },
        { arrivals: [['income'], ['expense']], merging: 'one device' },
        { arrivals: [['income'], ['expense']], merging: 'both devices' }
    ] as const)('counts a manual transfer once when $arrivals arrive and $merging merge', ({ arrivals, merging }) =>
        Effect.gen(function* () {
            const { cloud, deviceB } = yield* seedManualTransferOnBoth;

            for (const rows of arrivals) {
                yield* Effect.forEach(rows, row => seedBankRow(testDb, row));
                yield* pushDevice(testDb, cloud);
                yield* pullDevice(deviceB, cloud, 'device-b');
                yield* merging === 'both devices'
                    ? reapplyOnBoth(deviceB)
                    : reapplyAutomation(testDb, yield* syncIdsOf(testDb, 'transactions'));
                yield* refreshAndSettle(deviceB, cloud);
            }

            expect(yield* readBalances(testDb)).toEqual([-AMOUNT, AMOUNT]);
            expect(yield* readBalances(deviceB)).toEqual([-AMOUNT, AMOUNT]);
            expect(yield* deviceB.$client.unsafe('SELECT * FROM sync_pending')).toEqual([]);
            yield* expectBalancesConverged(deviceB);
        }).pipe(Effect.provide(makeTestDbLayer(null)))
    );
});
