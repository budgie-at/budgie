import { assertStoredBalancesMatchLedger, makeTestDbLayer, TestSeedService } from '@budgie-at/test-kit';
import { UnconsolidationService } from '@budgie/consolidation';
import {
    convertFromMicroUnits,
    Db,
    TransactionConsolidationRepository,
    TransactionConsolidationTypeEnum,
    TransactionEntryTypeEnum
} from '@budgie/contracts';
import { TransactionService } from '@budgie/ledger';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import {
    testDb,
    bootstrapDevices,
    expectSettled,
    pullDevice,
    pullWithAutomation,
    pushDevice,
    readOutboxRows,
    reapplyAutomation,
    reapplyOnBoth,
    refreshAllBalances,
    refreshAndSettle,
    seedP2pFiatTransferFixture,
    seedP2pPair,
    syncIdsOf,
    TestLayer,
    OPERATED_AT,
    P2P_OPERATED_AT,
    P2P_UAH_TOTAL,
    P2P_USDT_AMOUNT
} from '../../harness';

import type { FakeCloudTransport } from '../../harness/cloud/fake-cloud-transport';
import type { DB } from '@budgie/contracts';

const AMOUNT = 10_000_000;
const DELIVERIES = [1, 2, 3, 10].flatMap(chunkSize => (['upload', 'reverse', 'shuffled'] as const).map(order => ({ chunkSize, order })));
const FIRST_LEG_AMOUNT = P2P_UAH_TOTAL * 0.96;

const copyExchangeRates = (database: DB) =>
    Effect.gen(function* () {
        const rates = yield* testDb.$client.unsafe<{ readonly base: string; readonly quote: string; readonly rate: number }>(
            `SELECT base.code AS base, quote.code AS quote, exchange_rate.rate AS rate FROM exchange_rates exchange_rate
            INNER JOIN instruments base ON base.id = exchange_rate.base_instrument_id
            INNER JOIN instruments quote ON quote.id = exchange_rate.quote_instrument_id`
        );

        for (const { base, quote, rate } of rates) {
            yield* database.$client.unsafe(
                `INSERT INTO exchange_rates (source, base_instrument_id, quote_instrument_id, rate)
                SELECT 'test', base.id, quote.id, ? FROM instruments base, instruments quote WHERE base.code = ? AND quote.code = ?`,
                [rate, base, quote]
            );
        }
    });

const ledgerTotalOf = (database: DB, accountSyncId: string | null) =>
    database.$client
        .unsafe<{ readonly total: number }>(
            `SELECT SUM(CASE entry.type WHEN 'DEBIT' THEN entry.amount ELSE -entry.amount END) AS total
            FROM transaction_entries entry
            INNER JOIN transactions ON transactions.id = entry.transaction_id
            INNER JOIN accounts ON accounts.id = entry.account_id
            WHERE accounts.sync_id = ? AND entry.deleted_at IS NULL AND entry.original_transaction_id IS NULL
                AND transactions.deleted_at IS NULL AND transactions.consolidation_parent_transaction_id IS NULL`,
            [accountSyncId]
        )
        .pipe(Effect.map(([{ total }]) => total));

const canonicalIdsOf = (database: DB) =>
    database.$client
        .unsafe<{ readonly id: number }>(
            `SELECT id FROM transactions WHERE deleted_at IS NULL AND consolidation_type IS NOT NULL AND consolidation_parent_transaction_id IS NULL`
        )
        .pipe(Effect.map(rows => rows.map(({ id }) => id)));

const rejectedGroupsOf = (database: DB) =>
    database.$client.unsafe<{ readonly syncId: string; readonly memberSyncIds: string }>(
        `SELECT sync_id AS syncId, member_sync_ids AS memberSyncIds FROM transaction_rejected_groups ORDER BY sync_id`
    );

const expectSeparated = (database: DB) =>
    Effect.gen(function* () {
        expect(yield* canonicalIdsOf(database)).toEqual([]);
        expect(
            yield* database.$client.unsafe<{ readonly count: number }>(
                `SELECT COUNT(*) AS count FROM transactions WHERE deleted_at IS NULL AND consolidation_parent_transaction_id IS NULL AND consolidation_type IS NULL`
            )
        ).toEqual([{ count: 2 }]);
        expect(
            yield* database.$client.unsafe<{ readonly count: number }>(`SELECT COUNT(*) AS count FROM transaction_rejected_groups`)
        ).toEqual([{ count: 2 }]);
    });

const seedPair = Effect.gen(function* () {
    const { deviceB, cloud } = yield* bootstrapDevices(seed => seed.accountPair());
    const seedA = new TestSeedService(testDb);
    const [{ id: transferMccId }] = yield* testDb.$client.unsafe<{ readonly id: number }>(
        `SELECT id FROM mcc_categories WHERE mcc = '4829'`
    );
    const [fromAccount, toAccount] = yield* testDb.$client.unsafe<{ readonly id: number }>(
        `SELECT id FROM accounts WHERE external_id IN ('mono-from', 'mono-to') ORDER BY external_id`
    );

    yield* seedA.bankPairExpense(
        { externalId: 'tx-expense', operatedAt: OPERATED_AT },
        { accountId: fromAccount.id, amount: AMOUNT, mccCategoryId: transferMccId }
    );
    yield* seedA.bankPairIncome(
        { externalId: 'tx-income', operatedAt: new Date(OPERATED_AT.getTime() + 5_000) },
        { accountId: toAccount.id, amount: AMOUNT, mccCategoryId: transferMccId }
    );
    yield* pushDevice(testDb, cloud);
    yield* pullDevice(deviceB, cloud, 'device-b');

    return { deviceB, cloud };
});

const seedPairOnBoth = Effect.gen(function* () {
    const devices = yield* seedPair;

    yield* reapplyAutomation(testDb, yield* syncIdsOf(testDb, 'transactions'));

    return devices;
});

const separateOnA = Effect.gen(function* () {
    const [canonicalId] = yield* canonicalIdsOf(testDb);

    yield* Effect.flatMap(TransactionService, service => service.revertConsolidationByUser(canonicalId)).pipe(Effect.provide(TestLayer));
});

const separateOnB = Effect.fnUntraced(function* (deviceB: DB) {
    const [canonicalId] = yield* canonicalIdsOf(deviceB);

    yield* Effect.flatMap(UnconsolidationService, service => service.revertByUser(canonicalId)).pipe(
        Effect.provide(UnconsolidationService.layer),
        Effect.provideService(Db, deviceB)
    );
});

const editInApp = Effect.fnUntraced(function* (externalId: string, amounts: readonly number[]) {
    const [{ id, accountId, type }] = yield* testDb.$client.unsafe<{
        readonly id: number;
        readonly accountId: number;
        readonly type: TransactionEntryTypeEnum;
    }>(`SELECT transaction_id AS id, account_id AS accountId, type FROM transaction_entries WHERE external_id = ?`, [externalId]);

    yield* Effect.flatMap(TransactionService, service =>
        service.updateById(id, {
            entries: amounts.map(amount => ({
                accountId,
                amount: convertFromMicroUnits(amount),
                type,
                exchangeRate: 1,
                categoryId: null,
                mccCategoryId: null
            })),
            tagIds: []
        })
    ).pipe(Effect.provide(TestLayer));
});

const expectAccountTotalOnBoth = Effect.fnUntraced(function* (
    { deviceB, cloud }: { readonly deviceB: DB; readonly cloud: FakeCloudTransport },
    total: number
) {
    const [{ syncId }] = yield* testDb.$client.unsafe<{ readonly syncId: string }>(
        `SELECT sync_id AS syncId FROM accounts WHERE external_id = 'mono-from'`
    );

    yield* refreshAndSettle(deviceB, cloud);

    for (const database of [testDb, deviceB]) {
        const [balance] = yield* database.$client.unsafe<{ readonly amount: number }>(
            `SELECT balance.amount AS amount FROM account_balances balance INNER JOIN accounts ON accounts.id = balance.account_id WHERE accounts.sync_id = ?`,
            [syncId]
        );

        expect(balance.amount).toBe(total);
        yield* assertStoredBalancesMatchLedger(database);
    }
});

const expectExpenseOnBoth = Effect.fnUntraced(function* (
    { deviceB, cloud }: { readonly deviceB: DB; readonly cloud: FakeCloudTransport },
    amounts: readonly number[],
    delivery: (typeof DELIVERIES)[number]
) {
    const [{ syncId }] = yield* testDb.$client.unsafe<{ readonly syncId: string }>(
        `SELECT sync_id AS syncId FROM accounts WHERE external_id = 'mono-from'`
    );

    yield* pushDevice(testDb, cloud);
    yield* pullWithAutomation(deviceB, cloud, 'device-b', delivery);
    yield* refreshAndSettle(deviceB, cloud);

    for (const database of [testDb, deviceB]) {
        expect(
            yield* database.$client.unsafe(
                `SELECT entry.amount AS amount FROM transaction_entries entry
                INNER JOIN accounts ON accounts.id = entry.account_id
                WHERE accounts.sync_id = ? AND entry.deleted_at IS NULL ORDER BY entry.amount`,
                [syncId]
            )
        ).toEqual(amounts.map(amount => ({ amount })));
        expect(yield* ledgerTotalOf(database, syncId)).toBe(-amounts.reduce((total, amount) => total + amount, 0));
    }
});

const seedRefundMergedOnB = Effect.gen(function* () {
    const { deviceB, cloud } = yield* bootstrapDevices(seed => seed.accountPair());
    const [from, to] = yield* testDb.$client.unsafe<{ readonly id: number }>(
        `SELECT id FROM accounts WHERE external_id IN ('mono-from', 'mono-to') ORDER BY external_id`
    );

    yield* new TestSeedService(testDb).refundedExpense({ accountId: from.id, expenseAmount: AMOUNT, refundAmounts: [4_000_000] });
    yield* pushDevice(testDb, cloud);
    yield* pullDevice(deviceB, cloud, 'device-b');
    yield* reapplyAutomation(deviceB, yield* syncIdsOf(deviceB, 'transactions'));

    return { deviceB, cloud, to };
});

const expectRefundEditCounted = Effect.fnUntraced(function* (
    { deviceB, cloud }: { readonly deviceB: DB; readonly cloud: FakeCloudTransport },
    delivery: (typeof DELIVERIES)[number]
) {
    yield* editInApp('rf-refund-0', [3_000_000]);
    yield* pushDevice(testDb, cloud);
    yield* pullWithAutomation(deviceB, cloud, 'device-b', delivery);
    yield* expectAccountTotalOnBoth({ deviceB, cloud }, -7_000_000);
});

const deleteMergedExpenseOnB = Effect.gen(function* () {
    const { deviceB, cloud } = yield* seedPair;

    yield* reapplyAutomation(deviceB, yield* syncIdsOf(deviceB, 'transactions'));
    yield* deviceB.$client.unsafe(`DELETE FROM transaction_entries WHERE external_id = 'tx-expense'`);
    yield* refreshAllBalances(deviceB);

    return { deviceB, cloud };
});

const mergeOnBothThenSeparateOnA = Effect.gen(function* () {
    const { deviceB, cloud } = yield* seedPairOnBoth;

    yield* reapplyAutomation(deviceB, yield* syncIdsOf(deviceB, 'transactions'));

    expect(yield* canonicalIdsOf(deviceB)).toHaveLength(1);

    yield* separateOnA;

    return { deviceB, cloud };
});

const mergeOnAThenSeparateAfterSync = Effect.gen(function* () {
    const { deviceB, cloud } = yield* seedPairOnBoth;

    yield* pushDevice(testDb, cloud);
    yield* pullWithAutomation(deviceB, cloud, 'device-b');
    yield* pushDevice(deviceB, cloud);
    yield* pullWithAutomation(testDb, cloud, 'device-a');
    yield* separateOnA;

    return { deviceB, cloud };
});

const expectConverged = (deviceB: DB, cloud: FakeCloudTransport) =>
    Effect.gen(function* () {
        const rounds = yield* refreshAndSettle(deviceB, cloud);

        yield* expectSeparated(testDb);
        yield* expectSeparated(deviceB);
        yield* expectSettled(deviceB, rounds, 4);
        yield* reapplyOnBoth(deviceB);
        yield* expectSeparated(testDb);
        yield* expectSeparated(deviceB);
    });

const seedNestedPairOnBoth = Effect.gen(function* () {
    const { deviceB, cloud } = yield* bootstrapDevices(seed => seed.accountPair());
    const seedA = new TestSeedService(testDb);
    const [{ id: mccCategoryId }] = yield* testDb.$client.unsafe<{ readonly id: number }>(
        `SELECT id FROM mcc_categories WHERE mcc = '4829'`
    );
    const [from, to] = yield* testDb.$client.unsafe<{ readonly id: number; readonly syncId: string }>(
        `SELECT id, sync_id AS syncId FROM accounts WHERE external_id IN ('mono-from', 'mono-to') ORDER BY external_id`
    );
    const secondsLater = (seconds: number) => new Date(OPERATED_AT.getTime() + seconds * 1000);

    yield* seedA.bankPairExpense({ externalId: 'expense', operatedAt: OPERATED_AT }, { accountId: from.id, amount: AMOUNT, mccCategoryId });
    yield* seedA.bankPairIncome({ externalId: 'income', operatedAt: secondsLater(1) }, { accountId: to.id, amount: AMOUNT, mccCategoryId });
    yield* seedA.bankPairIncome(
        { externalId: 'duplicate', operatedAt: secondsLater(2) },
        { accountId: to.id, amount: AMOUNT, mccCategoryId }
    );
    yield* pushDevice(testDb, cloud);
    yield* pullDevice(deviceB, cloud, 'device-b');
    yield* reapplyOnBoth(deviceB);

    return { deviceB, cloud, from, to };
});

const expectNestedTotals = (
    { deviceB, cloud, from, to }: Effect.Success<typeof seedNestedPairOnBoth>,
    chunkSize: number,
    isMergeUploaded: boolean
) =>
    Effect.gen(function* () {
        if (isMergeUploaded) {
            yield* pushDevice(deviceB, cloud);
        }

        yield* pushDevice(testDb, cloud);
        yield* pullWithAutomation(deviceB, cloud, 'device-b', { chunkSize });
        yield* refreshAndSettle(deviceB, cloud);

        for (const database of [testDb, deviceB]) {
            expect(yield* ledgerTotalOf(database, from.syncId)).toBe(-AMOUNT);
            expect(yield* ledgerTotalOf(database, to.syncId)).toBe(2 * AMOUNT);
        }
    });

describe('cloud-sync/automation-rejected-group', () => {
    it.layer(makeTestDbLayer(null), { excludeTestServices: true })('two devices', it => {
        it.effect('separates an automatic merge on the other device once the separated group arrives', () =>
            Effect.gen(function* () {
                const { deviceB, cloud } = yield* mergeOnBothThenSeparateOnA;

                yield* pushDevice(testDb, cloud);
                yield* pullWithAutomation(deviceB, cloud, 'device-b');

                yield* expectSeparated(deviceB);
                yield* expectConverged(deviceB, cloud);
            })
        );

        it.effect.each([1, 2, 3])('stays separated when the separation arrives in batches of %i', chunkSize =>
            Effect.gen(function* () {
                const { deviceB, cloud } = yield* seedPairOnBoth;

                yield* pushDevice(testDb, cloud);
                yield* pullWithAutomation(deviceB, cloud, 'device-b', { chunkSize });

                expect(yield* canonicalIdsOf(deviceB)).toHaveLength(1);

                yield* separateOnA;
                yield* pushDevice(testDb, cloud);
                yield* pullWithAutomation(deviceB, cloud, 'device-b', { chunkSize });

                yield* expectSeparated(deviceB);
                yield* expectConverged(deviceB, cloud);
            })
        );

        it.effect.each([1, 2, 10])('separates a larger merge that loses members to another device, in batches of %i', chunkSize =>
            Effect.gen(function* () {
                const {
                    deviceB,
                    cloud,
                    seedB,
                    seeded: { bankAccount, binanceAccount }
                } = yield* bootstrapDevices(() => seedP2pFiatTransferFixture().pipe(Effect.provide(TestLayer)));
                const [accountOnB] = yield* deviceB.$client.unsafe<{ readonly id: number }>(`SELECT id FROM accounts WHERE sync_id = ?`, [
                    bankAccount.syncId
                ]);

                yield* seedP2pPair(
                    { externalId: 'bank-1', accountId: bankAccount.id, amount: FIRST_LEG_AMOUNT },
                    { externalId: 'binance:c2c:buy', accountId: binanceAccount.id, amount: P2P_USDT_AMOUNT }
                ).pipe(Effect.provide(TestLayer));
                yield* pushDevice(testDb, cloud);
                yield* pullDevice(deviceB, cloud, 'device-b');
                yield* reapplyAutomation(testDb, yield* syncIdsOf(testDb, 'transactions'));
                yield* separateOnA;
                yield* seedB.bankPairExpense(
                    { externalId: 'bank-2', operatedAt: P2P_OPERATED_AT },
                    { accountId: accountOnB.id, amount: P2P_UAH_TOTAL - FIRST_LEG_AMOUNT }
                );
                yield* copyExchangeRates(deviceB);
                yield* reapplyAutomation(deviceB, yield* syncIdsOf(deviceB, 'transactions'));

                expect(yield* canonicalIdsOf(deviceB)).toHaveLength(1);

                yield* pushDevice(deviceB, cloud);
                yield* pullWithAutomation(testDb, cloud, 'device-a', { chunkSize });
                yield* pushDevice(testDb, cloud);
                yield* pullWithAutomation(deviceB, cloud, 'device-b', { chunkSize });
                yield* pushDevice(deviceB, cloud);
                yield* pullWithAutomation(testDb, cloud, 'device-a', { chunkSize });

                const rounds = yield* refreshAndSettle(deviceB, cloud);

                expect(yield* canonicalIdsOf(testDb)).toEqual([]);
                expect(yield* canonicalIdsOf(deviceB)).toEqual([]);
                expect(yield* ledgerTotalOf(testDb, bankAccount.syncId)).toBe(-P2P_UAH_TOTAL);
                expect(yield* ledgerTotalOf(deviceB, bankAccount.syncId)).toBe(-P2P_UAH_TOTAL);
                yield* expectSettled(deviceB, rounds, 4);
            })
        );

        it.effect.each([
            { chunkSize: 1, isMergeUploaded: true },
            { chunkSize: 3, isMergeUploaded: true },
            { chunkSize: 100, isMergeUploaded: true },
            { chunkSize: 1, isMergeUploaded: false },
            { chunkSize: 2, isMergeUploaded: false },
            { chunkSize: 3, isMergeUploaded: false }
        ])('counts a nested transfer once after its outer merge is separated: %o', ({ chunkSize, isMergeUploaded }) =>
            Effect.gen(function* () {
                const { deviceB, cloud, from, to } = yield* seedNestedPairOnBoth;

                yield* reapplyOnBoth(deviceB);
                yield* separateOnA;

                yield* expectNestedTotals({ deviceB, cloud, from, to }, chunkSize, isMergeUploaded);
            })
        );

        it.effect.each([
            { chunkSize: 1, isMergeUploaded: false },
            { chunkSize: 3, isMergeUploaded: false },
            { chunkSize: 100, isMergeUploaded: false },
            { chunkSize: 1, isMergeUploaded: true },
            { chunkSize: 100, isMergeUploaded: true }
        ])('undoes the outer merge when its inner merge is separated elsewhere: %o', ({ chunkSize, isMergeUploaded }) =>
            Effect.gen(function* () {
                const nested = yield* seedNestedPairOnBoth;

                yield* reapplyAutomation(nested.deviceB, yield* syncIdsOf(nested.deviceB, 'transactions'));
                yield* separateOnA;
                yield* expectNestedTotals(nested, chunkSize, isMergeUploaded);
            })
        );

        it.effect.each(DELIVERIES)('keeps both parts of a split bank expense when its merge is separated: %j', delivery =>
            Effect.gen(function* () {
                const devices = yield* mergeOnBothThenSeparateOnA;

                yield* testDb.$client.unsafe(
                    `UPDATE transaction_entries SET amount = 6000000, base_amount = 6000000 WHERE external_id = 'tx-expense'`
                );
                yield* testDb.$client.unsafe(
                    `INSERT INTO transaction_entries (sync_id, transaction_id, account_id, type, amount, category_source, exchange_rate)
                    SELECT '5b117000-0000-4000-8000-000000000001', transaction_id, account_id, type, 4000000, 'USER', 1
                    FROM transaction_entries WHERE external_id = 'tx-expense'`
                );
                yield* expectExpenseOnBoth(devices, [4_000_000, 6_000_000], delivery);
            })
        );

        it.effect.each(
            [false, true].flatMap(isMergeSynced =>
                [[4_000_000, 6_000_000], [6_000_000]].flatMap(amounts => DELIVERIES.map(delivery => ({ isMergeSynced, amounts, delivery })))
            )
        )('replaces a merged expense edited in the app on the other device: %j', ({ isMergeSynced, amounts, delivery }) =>
            Effect.gen(function* () {
                const devices = yield* isMergeSynced ? mergeOnAThenSeparateAfterSync : mergeOnBothThenSeparateOnA;

                yield* editInApp('tx-expense', amounts);
                yield* expectExpenseOnBoth(devices, amounts, delivery);
            })
        );

        it.effect.each(['upload', 'reverse'] as const)(
            'keeps a separated refund when the other device has an unsent edit on its expense, in %s order',
            order =>
                Effect.gen(function* () {
                    const { deviceB, cloud } = yield* seedRefundMergedOnB;

                    yield* pushDevice(deviceB, cloud);
                    yield* pullDevice(testDb, cloud, 'device-a');
                    yield* separateOnA;
                    yield* deviceB.$client.unsafe(
                        `UPDATE transaction_entries SET mcc_category_id = (SELECT MAX(id) FROM mcc_categories) WHERE external_id = 'rf-expense'`
                    );
                    yield* pushDevice(testDb, cloud);
                    yield* pullWithAutomation(deviceB, cloud, 'device-b', { chunkSize: 1, order });
                    yield* expectAccountTotalOnBoth({ deviceB, cloud }, -6_000_000);
                })
        );

        it.effect.each(['upload', 'reverse'] as const)(
            'counts a refund edited in the app while it sits in its expense, in %s order',
            order =>
                Effect.gen(function* () {
                    const { deviceB, cloud } = yield* seedRefundMergedOnB;

                    yield* expectRefundEditCounted({ deviceB, cloud }, { chunkSize: 1, order });
                })
        );

        it.effect.each(
            ['mcc_category_id = (SELECT MAX(id) FROM mcc_categories)', 'amount = 3500000, base_amount = 3500000'].flatMap(change =>
                DELIVERIES.map(delivery => ({ change, delivery }))
            )
        )('counts one refund when both devices change it while it sits in its expense: %j', ({ change, delivery }) =>
            Effect.gen(function* () {
                const { deviceB, cloud } = yield* seedRefundMergedOnB;

                yield* deviceB.$client.unsafe(`UPDATE transaction_entries SET ${change} WHERE external_id = 'rf-refund-0'`);
                yield* expectRefundEditCounted({ deviceB, cloud }, delivery);
            })
        );

        it.effect.each(DELIVERIES.filter(({ order }) => order === 'upload'))(
            'counts an app edit once when both devices separate the same refund: %j',
            delivery =>
                Effect.gen(function* () {
                    const { deviceB, cloud } = yield* seedRefundMergedOnB;

                    yield* pushDevice(deviceB, cloud);
                    yield* pullDevice(testDb, cloud, 'device-a');
                    yield* separateOnA;
                    yield* separateOnB(deviceB);
                    yield* editInApp('rf-refund-0', [3_000_000]);
                    yield* pushDevice(testDb, cloud);
                    yield* pullWithAutomation(deviceB, cloud, 'device-b', delivery);
                    yield* expectAccountTotalOnBoth({ deviceB, cloud }, -7_000_000);
                })
        );

        it.effect.each(DELIVERIES.filter(({ order }) => order === 'upload'))(
            'counts an app edit once when both devices separate the same transfer: %j',
            delivery =>
                Effect.gen(function* () {
                    const devices = yield* mergeOnAThenSeparateAfterSync;

                    yield* separateOnB(devices.deviceB);
                    yield* editInApp('tx-expense', [6_000_000]);
                    yield* expectExpenseOnBoth(devices, [6_000_000], delivery);
                })
        );

        it.effect.each(DELIVERIES)('receives a merge without uploading it again: %j', delivery =>
            Effect.gen(function* () {
                const { deviceB, cloud } = yield* seedPairOnBoth;

                yield* pushDevice(testDb, cloud);
                yield* pullDevice(deviceB, cloud, 'device-b', delivery);

                expect(yield* canonicalIdsOf(deviceB)).toHaveLength(1);
                expect(yield* readOutboxRows(deviceB)).toEqual([]);
            })
        );

        it.effect('keeps the source of a duplicate that the other device absorbed into a merged expense', () =>
            Effect.gen(function* () {
                const { deviceB, cloud } = yield* seedPair;
                const [{ id: accountId, syncId }] = yield* testDb.$client.unsafe<{ readonly id: number; readonly syncId: string }>(
                    `SELECT id, sync_id AS syncId FROM accounts WHERE external_id = 'mono-from'`
                );

                yield* reapplyAutomation(deviceB, yield* syncIdsOf(deviceB, 'transactions'));
                yield* new TestSeedService(testDb).bankPairExpense(
                    { externalId: 'tx-duplicate', operatedAt: OPERATED_AT },
                    { accountId, amount: AMOUNT }
                );
                yield* testDb.$client.unsafe(
                    `UPDATE transactions SET consolidation_parent_transaction_id = (SELECT id FROM transactions WHERE external_id = 'tx-expense')
                    WHERE external_id = 'tx-duplicate'`
                );
                yield* testDb.$client.unsafe(
                    `UPDATE transactions SET consolidation_type = 'MANUAL_EXPENSE_DUPLICATE' WHERE external_id = 'tx-expense'`
                );
                yield* testDb.$client.unsafe(
                    `UPDATE transaction_entries SET original_transaction_id = transaction_id,
                        transaction_id = (SELECT id FROM transactions WHERE external_id = 'tx-expense')
                    WHERE external_id = 'tx-duplicate'`
                );
                yield* refreshAllBalances(testDb);
                yield* pushDevice(testDb, cloud);
                yield* pullDevice(deviceB, cloud, 'device-b');

                expect(
                    yield* deviceB.$client.unsafe(
                        `SELECT source.external_id AS source FROM transaction_entries entry
                        INNER JOIN transactions source ON source.id = entry.original_transaction_id WHERE entry.external_id = 'tx-duplicate'`
                    )
                ).toEqual([{ source: 'tx-duplicate' }]);

                yield* separateOnB(deviceB);
                yield* refreshAndSettle(deviceB, cloud);

                for (const database of [testDb, deviceB]) {
                    expect(yield* ledgerTotalOf(database, syncId)).toBe(-AMOUNT);
                }
            })
        );

        it.effect('puts a replacement into the merge when its old entry is already gone', () =>
            Effect.gen(function* () {
                const { deviceB, cloud } = yield* deleteMergedExpenseOnB;

                yield* editInApp('tx-expense', [6_000_000]);
                yield* refreshAllBalances(testDb);
                yield* pushDevice(testDb, cloud);
                yield* pullDevice(deviceB, cloud, 'device-b');

                expect(
                    yield* deviceB.$client.unsafe(
                        `SELECT source.external_id AS source, entry.transaction_id AS holder FROM transaction_entries entry
                        INNER JOIN transactions source ON source.id = entry.original_transaction_id WHERE entry.amount = 6000000`
                    )
                ).toEqual([{ source: 'tx-expense', holder: (yield* canonicalIdsOf(deviceB))[0] }]);
            })
        );

        it.effect('removes a replaced merged entry whose market value was refreshed here', () =>
            Effect.gen(function* () {
                const devices = yield* mergeOnBothThenSeparateOnA;

                yield* devices.deviceB.$client.unsafe(
                    `UPDATE transaction_entries SET base_amount = 9000000 WHERE external_id = 'tx-expense'`
                );
                yield* editInApp('tx-expense', [6_000_000]);
                yield* expectExpenseOnBoth(devices, [6_000_000], { chunkSize: 1, order: 'upload' });
            })
        );

        it.effect.each(['amount = 7000000, base_amount = 7000000', `sync_id = '5b117000-0000-4000-8000-000000000004'`])(
            'uploads the merge again when an entry inside it changes: %s',
            change =>
                Effect.gen(function* () {
                    const { deviceB, cloud } = yield* seedPair;

                    yield* reapplyAutomation(deviceB, yield* syncIdsOf(deviceB, 'transactions'));

                    const [mergeId] = yield* canonicalIdsOf(deviceB);
                    const [{ syncId }] = yield* deviceB.$client.unsafe<{ readonly syncId: string }>(
                        `SELECT sync_id AS syncId FROM transactions WHERE id = ?`,
                        [mergeId]
                    );

                    yield* deviceB.$client.unsafe(`DELETE FROM sync_outbox WHERE sync_id = ?`, [syncId]);
                    yield* testDb.$client.unsafe(`UPDATE transaction_entries SET ${change} WHERE external_id = 'tx-expense'`);
                    yield* refreshAllBalances(testDb);
                    yield* pushDevice(testDb, cloud);
                    yield* pullDevice(deviceB, cloud, 'device-b');

                    expect((yield* readOutboxRows(deviceB)).map(row => row.syncId)).toContain(syncId);
                })
        );

        it.effect('applies an edited amount to an entry that sits in a merge', () =>
            Effect.gen(function* () {
                const { deviceB, cloud } = yield* seedPair;

                yield* reapplyAutomation(deviceB, yield* syncIdsOf(deviceB, 'transactions'));
                yield* refreshAllBalances(deviceB);
                yield* testDb.$client.unsafe(
                    `UPDATE transaction_entries SET amount = 7000000, base_amount = 7000000 WHERE external_id = 'tx-expense'`
                );
                yield* refreshAllBalances(testDb);
                yield* pushDevice(testDb, cloud);
                yield* pullDevice(deviceB, cloud, 'device-b');

                expect(
                    yield* deviceB.$client.unsafe(
                        `SELECT amount, original_transaction_id IS NOT NULL AS isMerged FROM transaction_entries WHERE external_id = 'tx-expense'`
                    )
                ).toEqual([{ amount: 7_000_000, isMerged: 1 }]);
                yield* assertStoredBalancesMatchLedger(deviceB);
            })
        );

        it.effect('refreshes the balance when an edited refund sits in its expense', () =>
            Effect.gen(function* () {
                const { deviceB, cloud } = yield* seedRefundMergedOnB;

                yield* testDb.$client.unsafe(
                    `UPDATE transaction_entries SET amount = 3000000, base_amount = 3000000 WHERE external_id = 'rf-refund-0'`
                );
                yield* refreshAllBalances(testDb);
                yield* pushDevice(testDb, cloud);
                yield* pullDevice(deviceB, cloud, 'device-b');

                expect(
                    yield* deviceB.$client.unsafe(
                        `SELECT amount, original_transaction_id IS NOT NULL AS isMerged FROM transaction_entries WHERE external_id = 'rf-refund-0'`
                    )
                ).toEqual([{ amount: 3_000_000, isMerged: 1 }]);
                yield* assertStoredBalancesMatchLedger(deviceB);
            })
        );

        it.effect('refreshes both accounts when an incoming refund leaves its merge for another account', () =>
            Effect.gen(function* () {
                const { deviceB, cloud, to } = yield* seedRefundMergedOnB;

                yield* pushDevice(deviceB, cloud);
                yield* testDb.$client.unsafe(`UPDATE transaction_entries SET account_id = ? WHERE external_id = 'rf-refund-0'`, [to.id]);
                yield* refreshAllBalances(testDb);
                yield* pushDevice(testDb, cloud);
                yield* pullDevice(deviceB, cloud, 'device-b');

                yield* assertStoredBalancesMatchLedger(deviceB);
            })
        );

        it.effect.each(['upload', 'reverse'] as const)('keeps an entry the other device moved into its merge, in %s order', order =>
            Effect.gen(function* () {
                const { deviceB, cloud } = yield* seedPairOnBoth;

                yield* deviceB.$client.unsafe(
                    `INSERT INTO transaction_entries (sync_id, transaction_id, account_id, type, amount, category_source, exchange_rate)
                    SELECT '5b117000-0000-4000-8000-000000000003', transaction_id, account_id, type, 1000000, 'USER', 1
                    FROM transaction_entries WHERE external_id = 'tx-expense'`
                );
                yield* refreshAllBalances(deviceB);
                yield* pushDevice(testDb, cloud);
                yield* pullDevice(deviceB, cloud, 'device-b', { chunkSize: 1, order });

                expect(
                    yield* deviceB.$client.unsafe(
                        `SELECT original_transaction_id IS NOT NULL AS isMerged FROM transaction_entries WHERE external_id = 'tx-expense'`
                    )
                ).toEqual([{ isMerged: 1 }]);
            })
        );

        it.effect('does not bring back a merged entry the user deleted', () =>
            Effect.gen(function* () {
                const { deviceB, cloud } = yield* deleteMergedExpenseOnB;

                yield* testDb.$client.unsafe(`UPDATE transaction_entries SET amount = 7000000 WHERE external_id = 'tx-expense'`);
                yield* refreshAllBalances(testDb);
                yield* pushDevice(testDb, cloud);
                yield* pullDevice(deviceB, cloud, 'device-b');

                expect(yield* deviceB.$client.unsafe(`SELECT id FROM transaction_entries WHERE external_id = 'tx-expense'`)).toEqual([]);
            })
        );

        it.effect.each([
            { type: TransactionConsolidationTypeEnum.TRANSFER_PAIR, entryCount: 1 },
            { type: TransactionConsolidationTypeEnum.REFUND, entryCount: 2 },
            { type: TransactionConsolidationTypeEnum.MANUAL_EXPENSE_DUPLICATE, entryCount: 2 }
        ])('drops a moved entry only when its original is a generated merge: %o', ({ type, entryCount }) =>
            Effect.gen(function* () {
                yield* seedPairOnBoth;

                const [mergeId] = yield* canonicalIdsOf(testDb);

                yield* testDb.$client.unsafe(
                    `UPDATE transactions SET consolidation_type = ?, external_id = NULL, external_source = NULL WHERE external_id = 'tx-expense'`,
                    [type]
                );
                yield* testDb.$client.unsafe(
                    `INSERT INTO transaction_entries (sync_id, transaction_id, account_id, type, kind, amount, category_source, exchange_rate)
                    SELECT '5b117000-0000-4000-8000-000000000002', original_transaction_id, account_id, type, kind, 4000000, 'USER', 1
                    FROM transaction_entries WHERE external_id = 'tx-expense'`
                );
                yield* Effect.flatMap(TransactionConsolidationRepository, repository =>
                    repository.deleteMovedEntriesHeldByOriginalMerges(mergeId)
                ).pipe(Effect.provide(TransactionConsolidationRepository.layer), Effect.provideService(Db, testDb));

                expect(
                    yield* testDb.$client.unsafe(
                        `SELECT COUNT(*) AS count FROM transaction_entries
                        WHERE external_id = 'tx-expense' OR sync_id = '5b117000-0000-4000-8000-000000000002'`
                    )
                ).toEqual([{ count: entryCount }]);
            })
        );

        it.effect('separates the merge on a replayed apply that changes no rows after an interrupted one', () =>
            Effect.gen(function* () {
                const { deviceB, cloud } = yield* mergeOnBothThenSeparateOnA;

                yield* pushDevice(testDb, cloud);
                yield* pushDevice(deviceB, cloud);
                yield* pullDevice(testDb, cloud, 'device-a');

                expect(yield* canonicalIdsOf(testDb)).toHaveLength(1);

                yield* reapplyAutomation(testDb, []);
                yield* expectSeparated(testDb);
            })
        );

        it.effect('separates again on the separating device when the other device uploads its merge first', () =>
            Effect.gen(function* () {
                const { deviceB, cloud } = yield* mergeOnBothThenSeparateOnA;

                yield* pushDevice(deviceB, cloud);
                yield* pullWithAutomation(testDb, cloud, 'device-a');

                yield* expectSeparated(testDb);
                yield* expectConverged(deviceB, cloud);
            })
        );

        it.effect('drops the held merge of the other device once its own separation is uploaded', () =>
            Effect.gen(function* () {
                const { deviceB, cloud } = yield* mergeOnBothThenSeparateOnA;

                yield* pushDevice(deviceB, cloud);
                yield* pullWithAutomation(testDb, cloud, 'device-a');
                yield* pushDevice(testDb, cloud);

                expect(yield* testDb.$client.unsafe(`SELECT * FROM sync_pending`)).toEqual([]);
            })
        );

        it.effect('converges on separate transactions when the merge and the separation upload concurrently', () =>
            Effect.gen(function* () {
                const { deviceB, cloud } = yield* mergeOnBothThenSeparateOnA;

                yield* expectConverged(deviceB, cloud);
            })
        );

        it.effect('adopts one rejected group when both devices separate the same merge offline', () =>
            Effect.gen(function* () {
                const { deviceB, cloud } = yield* mergeOnBothThenSeparateOnA;

                yield* separateOnB(deviceB);
                yield* expectConverged(deviceB, cloud);
                expect(yield* rejectedGroupsOf(deviceB)).toEqual(yield* rejectedGroupsOf(testDb));
                expect(yield* testDb.$client.unsafe(`SELECT * FROM sync_pending`)).toEqual([]);
                expect(yield* deviceB.$client.unsafe(`SELECT * FROM sync_pending`)).toEqual([]);
            })
        );
    });
});
