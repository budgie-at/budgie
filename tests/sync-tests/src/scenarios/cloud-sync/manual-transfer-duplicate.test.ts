import { makeTestDbLayer, TestSeedService } from '@budgie-at/test-kit';
import { AccountBalanceRepository, Db, SyncApplyStateRepository } from '@budgie/contracts';
import { TransactionService } from '@budgie/ledger';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import { isPositiveNumber } from '@rnw-community/shared';

import {
    bootstrapDevices,
    expectBalancesConverged,
    OPERATED_AT,
    pullDevice,
    pullWithAutomation,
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

const seedBankRow = (database: DB, type: 'expense' | 'income', fee = 0) =>
    Effect.gen(function* () {
        const seed = new TestSeedService(database);
        const [from, to] = yield* readAccounts(database);
        const [{ id: mccCategoryId }] = yield* database.$client.unsafe<{ readonly id: number }>(
            `SELECT id FROM mcc_categories WHERE mcc = '4829'`
        );
        const transaction = { externalId: type, operatedAt: new Date(OPERATED_AT.getTime() + 4000) };

        const { id } = yield* type === 'expense'
            ? seed.bankPairExpense(transaction, { accountId: from.id, amount: AMOUNT, mccCategoryId })
            : seed.bankPairIncome(transaction, { accountId: to.id, amount: AMOUNT, mccCategoryId });

        if (isPositiveNumber(fee)) {
            yield* seed.feeEntry(id, `${type}-fee`, { accountId: type === 'expense' ? from.id : to.id, amount: fee });
        }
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

const ARRIVALS = [[['expense', 'income']], [['expense'], ['income']], [['income'], ['expense']]] as const;

const CROSSED_MERGES = [
    { mergedFirstOnA: 'income', mergedFirstOnB: 'expense' },
    { mergedFirstOnA: 'expense', mergedFirstOnB: 'income' }
] as const;

const deliverBankRows = (
    { cloud, deviceB }: Effect.Success<typeof seedManualTransferOnBoth>,
    arrivals: (typeof ARRIVALS)[number],
    merging: string,
    fee = 0
) =>
    Effect.gen(function* () {
        for (const rows of arrivals) {
            yield* Effect.forEach(rows, row => seedBankRow(testDb, row, fee));
            yield* pushDevice(testDb, cloud);
            yield* pullDevice(deviceB, cloud, 'device-b');
            yield* merging === 'both devices'
                ? reapplyOnBoth(deviceB)
                : reapplyAutomation(testDb, yield* syncIdsOf(testDb, 'transactions'));
            yield* refreshAndSettle(deviceB, cloud);
        }
    });

const mergeFirst = (database: DB, row: 'expense' | 'income') =>
    Effect.gen(function* () {
        const setDeletedAt = (deletedAt: string) =>
            Effect.flatMap(SyncApplyStateRepository, repository =>
                repository.withoutTriggers(
                    database.$client.unsafe(
                        `UPDATE transactions SET deleted_at = ${deletedAt} WHERE external_id IN ('expense', 'income') AND external_id != '${row}'`
                    )
                )
            ).pipe(Effect.provide(SyncApplyStateRepository.layer), Effect.provideService(Db, database));

        yield* setDeletedAt('1');
        yield* reapplyAutomation(database, yield* syncIdsOf(database, 'transactions'));
        yield* setDeletedAt('NULL');
    });

const separateOn = (database: DB) =>
    Effect.gen(function* () {
        const [{ id: canonicalId }] = yield* database.$client.unsafe<{ readonly id: number }>(
            'SELECT consolidation_parent_transaction_id AS id FROM transactions WHERE deleted_at IS NULL AND consolidation_parent_transaction_id IS NOT NULL'
        );

        yield* Effect.flatMap(TransactionService, service => service.revertConsolidationByUser(canonicalId)).pipe(
            Effect.provide(TransactionService.layer),
            Effect.provideService(Db, database)
        );
    });

const editMergeOn = (database: DB) =>
    database.$client.unsafe(`UPDATE transactions SET title = 'Edited' WHERE consolidation_type IS NOT NULL`);

const editManualTransferOnBoth = ({ cloud, deviceB }: Effect.Success<typeof seedManualTransferOnBoth>, fee: number) =>
    Effect.gen(function* () {
        const seed = new TestSeedService(testDb);
        const [{ id }] = yield* testDb.$client.unsafe<{ readonly id: number }>(`SELECT id FROM transactions WHERE type = 'TRANSFER'`);

        yield* Effect.forEach(yield* readAccounts(testDb), account => seed.feeEntry(id, null, { accountId: account.id, amount: fee }));
        yield* testDb.$client.unsafe(`UPDATE transactions SET comment = 'Holidays', updated_by = 'user' WHERE id = ${id}`);
        yield* refreshAndSettle(deviceB, cloud);
    });

const readVisibleComments = (database: DB) =>
    database.$client.unsafe(
        'SELECT comment FROM transactions WHERE deleted_at IS NULL AND consolidation_parent_transaction_id IS NULL AND comment IS NOT NULL'
    );

const expectBalancesOnBoth = (deviceB: DB, expected: readonly number[]) =>
    Effect.gen(function* () {
        expect(yield* readBalances(testDb)).toEqual(expected);
        expect(yield* readBalances(deviceB)).toEqual(expected);
        yield* expectBalancesConverged(deviceB);
    });

describe('cloud-sync/manual-transfer-duplicate', () => {
    it.effect.each(ARRIVALS.flatMap(arrivals => ['one device', 'both devices'].map(merging => ({ arrivals, merging }))))(
        'counts a manual transfer once when $arrivals arrive and $merging merge',
        ({ arrivals, merging }) =>
            Effect.gen(function* () {
                const devices = yield* seedManualTransferOnBoth;

                yield* deliverBankRows(devices, arrivals, merging);

                yield* expectBalancesOnBoth(devices.deviceB, [-AMOUNT, AMOUNT]);
                expect(yield* devices.deviceB.$client.unsafe('SELECT * FROM sync_pending')).toEqual([]);
            }).pipe(Effect.provide(makeTestDbLayer(null)))
    );

    it.effect.each(ARRIVALS.flatMap(arrivals => ['one device', 'both devices'].map(merging => ({ arrivals, merging }))))(
        'keeps the comment and one bank fee of an edited manual transfer when $arrivals arrive and $merging merge',
        ({ arrivals, merging }) =>
            Effect.gen(function* () {
                const devices = yield* seedManualTransferOnBoth;
                const bankFee = 1_500_000;
                yield* editManualTransferOnBoth(devices, 1_000_000);

                yield* deliverBankRows(devices, arrivals, merging, bankFee);

                yield* expectBalancesOnBoth(devices.deviceB, [-AMOUNT - bankFee, AMOUNT - bankFee]);
                expect(yield* readVisibleComments(testDb)).toEqual([{ comment: 'Holidays' }]);
                expect(yield* readVisibleComments(devices.deviceB)).toEqual([{ comment: 'Holidays' }]);
                expect(yield* devices.deviceB.$client.unsafe('SELECT * FROM sync_pending')).toEqual([]);
            }).pipe(Effect.provide(makeTestDbLayer(null)))
    );

    it.effect('counts a manual transfer once when each device merges it with another bank row', () =>
        Effect.gen(function* () {
            const { cloud, deviceB } = yield* seedManualTransferOnBoth;

            yield* seedBankRow(testDb, 'income');
            yield* seedBankRow(deviceB, 'expense');
            yield* reapplyOnBoth(deviceB);
            yield* refreshAndSettle(deviceB, cloud);

            yield* expectBalancesOnBoth(deviceB, [-AMOUNT, AMOUNT]);
        }).pipe(Effect.provide(makeTestDbLayer(null)))
    );

    it.effect.each(
        CROSSED_MERGES.flatMap(merges =>
            (['settles', 'edits its merge', 'separates its merge'] as const).map(action => ({ ...merges, action }))
        )
    )(
        'keeps every amount when A merges the $mergedFirstOnA first, B the $mergedFirstOnB, and B $action next',
        ({ action, mergedFirstOnA, mergedFirstOnB }) =>
            Effect.gen(function* () {
                const { cloud, deviceB } = yield* seedManualTransferOnBoth;

                yield* seedBankRow(testDb, 'expense');
                yield* seedBankRow(testDb, 'income');
                yield* pushDevice(testDb, cloud);
                yield* pullDevice(deviceB, cloud, 'device-b');
                yield* mergeFirst(testDb, mergedFirstOnA);
                yield* mergeFirst(deviceB, mergedFirstOnB);
                yield* reapplyOnBoth(deviceB);
                yield* pushDevice(testDb, cloud);
                yield* pushDevice(deviceB, cloud);
                yield* pullWithAutomation(testDb, cloud, 'device-a');
                yield* pullWithAutomation(deviceB, cloud, 'device-b');

                if (action === 'edits its merge') {
                    yield* editMergeOn(deviceB);
                }

                if (action === 'separates its merge') {
                    yield* separateOn(deviceB);
                }

                yield* pushDevice(deviceB, cloud);
                yield* pullWithAutomation(testDb, cloud, 'device-a');
                yield* refreshAndSettle(deviceB, cloud);

                if (action !== 'separates its merge') {
                    yield* expectBalancesOnBoth(deviceB, [-AMOUNT, AMOUNT]);

                    yield* editMergeOn(deviceB);
                    yield* refreshAndSettle(deviceB, cloud);
                    yield* separateOn(testDb);
                    yield* refreshAndSettle(deviceB, cloud);
                }

                yield* expectBalancesOnBoth(deviceB, [-AMOUNT, 2 * AMOUNT]);
            }).pipe(Effect.provide(makeTestDbLayer(null)))
    );

    it.effect.each(ARRIVALS.flatMap(arrivals => [1, 2, 100].map(chunkSize => ({ arrivals, chunkSize }))))(
        'counts a manual transfer once after the income of $arrivals is separated and that arrives in batches of $chunkSize',
        ({ arrivals, chunkSize }) =>
            Effect.gen(function* () {
                const devices = yield* seedManualTransferOnBoth;
                const { cloud, deviceB } = devices;

                yield* deliverBankRows(devices, arrivals, 'one device');

                yield* separateOn(testDb);
                yield* pushDevice(testDb, cloud);
                yield* pullWithAutomation(deviceB, cloud, 'device-b', { chunkSize });
                yield* refreshAndSettle(deviceB, cloud);
                yield* reapplyOnBoth(deviceB);
                yield* refreshAndSettle(deviceB, cloud);

                yield* expectBalancesOnBoth(deviceB, [-AMOUNT, 2 * AMOUNT]);
                expect(yield* deviceB.$client.unsafe('SELECT * FROM sync_pending')).toEqual([]);
            }).pipe(Effect.provide(makeTestDbLayer(null)))
    );
});
