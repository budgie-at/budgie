import { makeTestDatabase } from '@budgie-at/test-kit';
import {
    AccountBalanceRepository,
    AccountTypeEnum,
    ExternalSourceEnum,
    HOUSEHOLD_SYNC_ZONE,
    InstrumentMarketEventTypeEnum,
    InstrumentPriceProviderEnum,
    InstrumentRepository,
    InstrumentTypeEnum,
    SyncZoneRoleEnum,
    TransactionEntityTable,
    TransactionEntryTypeEnum,
    TransactionTypeEnum,
    TransactionEntryEntityTable,
    TransactionEntryPositionRepository,
    HistoricalExchangeRateEntityTable,
    InstrumentDailyMarketPriceEntityTable,
    InstrumentMarketDataJobEntityTable,
    InstrumentMarketDataJobStatusEnum,
    convertFromMicroUnits,
    convertToMicroUnits
} from '@budgie/contracts';
import { BalanceAdjustmentService, SplitAdjustmentService, TransactionService } from '@budgie/ledger';
import { InstrumentDailyMarketPriceRepository, InstrumentMarketEventRepository, calculateInstrumentPosition } from '@budgie/market';
import { describe, expect, it } from '@effect/vitest';
import { eq, gt, gte, lt } from 'drizzle-orm';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { isDefined } from '@rnw-community/shared';

import {
    Db,
    DEVICE_B,
    FakeCloudTransport,
    MEMBER_DEVICE,
    TestSeedService,
    expectBalancesConverged,
    expectLedgers,
    expectNoRejections,
    expectSettled,
    makeTestDbLayer,
    pullDevice,
    pullHousehold,
    pullWithAutomation,
    pushDevice,
    queryRows,
    reconcileDevice,
    refreshAllBalances,
    resetTestDb,
    settleDevices,
    shareAccount,
    startHousehold,
    testDb,
    uploadDevice
} from '../../harness';
import { openOwnDevices, settleOwnDevices } from '../../harness/cloud/own-devices';

import type { OwnDevice } from '../../harness/cloud/own-devices';
import type { DB } from '@budgie/contracts';

const SPLIT_DAY = '2026-02-02';
const LATER_SPLIT_DAY = '2026-03-02';
const SYMBOL = 'SPLT';
const at = (day: string) => new Date(`${day}T12:00:00.000Z`);
const priceDays = Array.from({ length: 90 }, (_day, index) => new Date(Date.UTC(2026, 0, 1 + index)).toISOString().slice(0, 10));

const splitLayer = Layer.mergeAll(
    SplitAdjustmentService.layer,
    BalanceAdjustmentService.layer,
    TransactionService.layer,
    InstrumentRepository.layer,
    InstrumentDailyMarketPriceRepository.layer,
    InstrumentMarketEventRepository.layer,
    TransactionEntryPositionRepository.layer,
    AccountBalanceRepository.layer
);

const onSplitDevice = <A, E>(
    database: DB,
    effect: Effect.Effect<
        A,
        E,
        | Db
        | SplitAdjustmentService
        | BalanceAdjustmentService
        | TransactionService
        | InstrumentRepository
        | InstrumentDailyMarketPriceRepository
        | InstrumentMarketEventRepository
        | TransactionEntryPositionRepository
        | AccountBalanceRepository
    >
) => effect.pipe(Effect.provide(splitLayer), Effect.provideService(Db, database));

const readId = (database: DB, query: string) => database.$client.unsafe<{ readonly id: number }>(query).pipe(Effect.map(([row]) => row.id));

const prepareDevice = (database: DB, isPriced = true) =>
    Effect.gen(function* () {
        const dollarId = yield* readId(database, "SELECT id FROM instruments WHERE code = 'USD'");
        const stockId = yield* readId(database, `SELECT id FROM instruments WHERE code = 'YAHOO:${SYMBOL}'`);

        yield* database.$client.unsafe('UPDATE settings SET default_instrument_id = ?', [dollarId]);
        yield* onSplitDevice(
            database,
            Effect.flatMap(InstrumentDailyMarketPriceRepository, repository =>
                repository.bulkUpsert(
                    (isPriced ? priceDays : []).map(priceDate => ({
                        instrumentId: stockId,
                        quoteInstrumentId: dollarId,
                        priceDate,
                        price: 25,
                        adjustedPrice: 25,
                        marketCap: null,
                        volume: null,
                        source: 'test'
                    }))
                )
            )
        );

        return { dollarId, stockId };
    });

const seedHolding = (database: DB) =>
    Effect.gen(function* () {
        const dollarId = yield* readId(database, "SELECT id FROM instruments WHERE code = 'USD'");
        const stock = yield* onSplitDevice(
            database,
            Effect.flatMap(InstrumentRepository, repository =>
                repository.create({
                    code: `YAHOO:${SYMBOL}`,
                    name: SYMBOL,
                    symbol: SYMBOL,
                    type: InstrumentTypeEnum.EQUITY,
                    priceProvider: InstrumentPriceProviderEnum.YAHOO,
                    providerInstrumentId: SYMBOL,
                    quoteInstrumentId: dollarId
                })
            )
        );
        const account = yield* new TestSeedService(database).account({
            title: SYMBOL,
            instrumentId: stock.id,
            type: AccountTypeEnum.STOCKS
        });

        yield* prepareDevice(database);

        return account.id;
    });

const trade = (database: DB, accountId: number, units: number, day: string, cost: number, isEnteredLate = false) =>
    Effect.gen(function* () {
        const dollarId = yield* readId(database, "SELECT id FROM instruments WHERE code = 'USD'");
        const transaction = yield* new TestSeedService(database).manualExpense({
            accountId,
            amount: convertToMicroUnits(Math.abs(units)),
            operatedAt: at(day),
            title: 'Trade',
            type: units > 0 ? TransactionTypeEnum.INCOME : TransactionTypeEnum.EXPENSE
        });

        yield* database
            .update(TransactionEntryEntityTable)
            .set({ baseInstrumentId: dollarId, baseExchangeRate: cost / Math.abs(units), baseAmount: convertToMicroUnits(cost) })
            .where(eq(TransactionEntryEntityTable.transactionId, transaction.id));

        yield* recordedOn(database, transaction.id, isEnteredLate ? '2026-03-20' : day);

        yield* refreshAllBalances(database);
    });

const recordedOn = (database: DB, transactionId: number, day: string) =>
    database
        .update(TransactionEntityTable)
        .set({ createdAt: at(day), updatedAt: at(day) })
        .where(eq(TransactionEntityTable.id, transactionId));

const saveInEditor = (database: DB, transactionId: number, accountId: number, units: number | null = null) =>
    Effect.gen(function* () {
        const [stored] = yield* database
            .select({ transaction: TransactionEntityTable, entry: TransactionEntryEntityTable })
            .from(TransactionEntityTable)
            .innerJoin(TransactionEntryEntityTable, eq(TransactionEntryEntityTable.transactionId, TransactionEntityTable.id))
            .where(eq(TransactionEntityTable.id, transactionId));
        const isDebit = stored.entry.type === TransactionEntryTypeEnum.DEBIT;

        yield* onSplitDevice(
            database,
            Effect.flatMap(TransactionService, service =>
                service.updateById(transactionId, {
                    title: stored.transaction.title,
                    comment: 'Checked',
                    type: stored.transaction.type,
                    operatedAt: stored.transaction.operatedAt,
                    fromAccountId: isDebit ? null : accountId,
                    toAccountId: isDebit ? accountId : null,
                    exchangeRate: 1,
                    tagIds: [],
                    entries: [
                        {
                            accountId,
                            categoryId: null,
                            mccCategoryId: null,
                            amount: units ?? convertFromMicroUnits(stored.entry.amount),
                            type: stored.entry.type,
                            externalId: null,
                            exchangeRate: 1,
                            baseInstrumentId: stored.entry.baseInstrumentId,
                            baseExchangeRate: stored.entry.baseExchangeRate,
                            baseAmount: stored.entry.baseAmount,
                            toIban: null
                        }
                    ]
                })
            )
        );
    });

const storeSplit = (database: DB, eventDate = SPLIT_DAY, value = 4) =>
    Effect.gen(function* () {
        const stockId = yield* readId(database, `SELECT id FROM instruments WHERE code = 'YAHOO:${SYMBOL}'`);

        yield* onSplitDevice(
            database,
            Effect.flatMap(InstrumentMarketEventRepository, repository =>
                repository.insertMissing([
                    { instrumentId: stockId, type: InstrumentMarketEventTypeEnum.SPLIT, eventDate, value, source: 'test' }
                ])
            )
        );
    });

const reconcile = (database: DB, accountIds: readonly number[] | null = null) =>
    onSplitDevice(
        database,
        Effect.flatMap(SplitAdjustmentService, service => service.reconcile(accountIds))
    );

const reconcileWrites = (database: DB) =>
    Effect.gen(function* () {
        const statements: string[] = [];

        yield* reconcile(yield* makeTestDatabase(database.$client, statement => statements.push(statement)));

        return statements.filter(statement => /^\s*(insert|update|delete)\b/iu.test(statement));
    });

const correctByHandOn = (database: DB, accountId: number, day: string, units = 30) =>
    Effect.gen(function* () {
        yield* correctByHand(database, accountId, day, null, units);
        yield* recordedOn(database, yield* readId(database, "SELECT id FROM transactions WHERE title = 'Split'"), day);
    });

const correctByHand = (database: DB, accountId: number, day: string, externalSource: ExternalSourceEnum | null, units = 30) =>
    onSplitDevice(
        database,
        Effect.flatMap(BalanceAdjustmentService, service =>
            service.createFromSource(accountId, convertToMicroUnits(units), at(day), { title: 'Split', externalSource })
        )
    ).pipe(Effect.andThen(refreshAllBalances(database)));

const readSplitAdjustments = (database: DB) =>
    database.$client.unsafe<{
        readonly syncId: string;
        readonly isDeleted: number;
        readonly amount: number;
        readonly baseAmount: number;
        readonly entrySyncId: string;
    }>(
        `SELECT t.sync_id AS syncId, t.deleted_at IS NOT NULL AS isDeleted, e.amount, e.base_amount AS baseAmount, e.sync_id AS entrySyncId
         FROM transactions t JOIN transaction_entries e ON e.transaction_id = t.id
         WHERE t.type = 'ADJUSTMENT' AND t.title = '' AND e.deleted_at IS NULL ORDER BY t.id`
    );

const readLiveUnits = (database: DB, accountId: number) =>
    onSplitDevice(
        database,
        Effect.gen(function* () {
            const balance = (yield* (yield* AccountBalanceRepository).getByAccountId(accountId)).at(0)?.balance ?? 0;
            const stockId = yield* readId(database, `SELECT id FROM instruments WHERE code = 'YAHOO:${SYMBOL}'`);
            const dollarId = yield* readId(database, "SELECT id FROM instruments WHERE code = 'USD'");
            const position = calculateInstrumentPosition(
                yield* (yield* TransactionEntryPositionRepository).findInstrumentPositionEntries(stockId, dollarId)
            );

            return { balance, units: position.amount, costBasis: position.costBasis };
        })
    );

const seedSplitHolding = Effect.gen(function* () {
    const accountId = yield* seedHolding(testDb);

    yield* trade(testDb, accountId, 10, '2026-01-05', 1000);
    yield* storeSplit(testDb);

    return accountId;
});

const expectNoSplitAdjustment = (accountId: number) =>
    Effect.gen(function* () {
        yield* reconcile(testDb);

        expect(yield* readSplitAdjustments(testDb)).toStrictEqual([]);
        expect((yield* readLiveUnits(testDb, accountId)).balance).toBe(convertToMicroUnits(40));
    });

const expectOwnAdjustmentArchived = (accountId: number) =>
    Effect.gen(function* () {
        expect((yield* readSplitAdjustments(testDb)).map(adjustment => adjustment.isDeleted)).toStrictEqual([1]);
        expect((yield* readLiveUnits(testDb, accountId)).balance).toBe(convertToMicroUnits(40));
    });

const expectArchivedByStatement = (accountId: number) =>
    Effect.gen(function* () {
        yield* correctByHand(testDb, accountId, SPLIT_DAY, ExternalSourceEnum.CSV);
        yield* reconcile(testDb);
        yield* expectOwnAdjustmentArchived(accountId);
    });

const seedOpeningHolding = (units: number, splitValue: number, backdatedUnits = 0) =>
    Effect.gen(function* () {
        const accountId = yield* seedHolding(testDb);

        yield* correctByHand(testDb, accountId, '2025-12-20', null, units);

        if (backdatedUnits !== 0) {
            yield* trade(testDb, accountId, backdatedUnits, '2026-01-20', 0, true);
        }

        yield* storeSplit(testDb, SPLIT_DAY, splitValue);

        return accountId;
    });

const seedSaleAtSplitMoment = Effect.gen(function* () {
    const accountId = yield* seedHolding(testDb);

    yield* trade(testDb, accountId, 10, '2026-01-05', 1000);
    yield* trade(testDb, accountId, -20, SPLIT_DAY, 500);
    yield* testDb.$client.unsafe(
        `UPDATE transactions SET operated_at = ${Date.parse(`${SPLIT_DAY}T00:00:00.000Z`) / 1000} WHERE type = 'EXPENSE'`
    );
    yield* storeSplit(testDb);
    yield* reconcile(testDb);

    return accountId;
});

const bootstrapSplitDevices = (isPricedOnB = true, seed: Effect.Effect<number, unknown> = seedSplitHolding) =>
    Effect.gen(function* () {
        const deviceB = yield* Db;
        const cloud = new FakeCloudTransport();

        yield* resetTestDb(deviceB);

        const accountId = yield* seed;

        yield* pushDevice(testDb, cloud);
        yield* pullDevice(deviceB, cloud, DEVICE_B);
        yield* prepareDevice(deviceB, isPricedOnB);

        return { deviceB, cloud, accountId };
    });

const bootstrapAppliedSplitDevices = Effect.gen(function* () {
    const devices = yield* bootstrapSplitDevices();

    yield* storeSplit(devices.deviceB);
    yield* reconcile(testDb);
    yield* settleDevices(testDb, devices.deviceB, devices.cloud);

    return devices;
});

const expectOneLiveAdjustment = (deviceB: DB, amount: number) =>
    Effect.gen(function* () {
        const adjustments = yield* readSplitAdjustments(testDb);

        expect(adjustments.map(adjustment => [adjustment.amount, adjustment.isDeleted])).toStrictEqual([[convertToMicroUnits(amount), 0]]);
        expect(yield* readSplitAdjustments(deviceB)).toEqual(adjustments);
        yield* expectBalancesConverged(deviceB);
    });

const seedOwnSplit = Effect.fnUntraced(function* (devices: readonly OwnDevice[]) {
    const [{ database }] = devices;
    const accountId = yield* seedHolding(database);

    yield* trade(database, accountId, 10, '2026-01-05', 1000);
    yield* storeSplit(database);
    yield* reconcile(database);
    yield* settleOwnDevices(devices);
    yield* correctByHand(database, accountId, SPLIT_DAY, ExternalSourceEnum.CSV);
    yield* reconcile(database);

    return accountId;
});

const correctByHandThenTradeLate = (units: number, cost: number) =>
    Effect.gen(function* () {
        const accountId = yield* seedSplitHolding;

        yield* correctByHandOn(testDb, accountId, '2026-02-09');
        yield* trade(testDb, accountId, units, '2026-01-20', cost, true);
        yield* reconcile(testDb);

        return accountId;
    });

const expectDevicesConverged = (
    { deviceB, cloud, accountId }: Effect.Success<ReturnType<typeof bootstrapSplitDevices>>,
    units: readonly number[],
    balance: number
) =>
    Effect.gen(function* () {
        yield* reconcile(deviceB);
        yield* expectSettled(deviceB, yield* settleDevices(testDb, deviceB, cloud), 2);

        const adjustments = yield* readSplitAdjustments(testDb);

        expect(adjustments.map(adjustment => [adjustment.amount, adjustment.isDeleted])).toStrictEqual(
            units.map(amount => [convertToMicroUnits(amount), 0])
        );
        expect(yield* readSplitAdjustments(deviceB)).toEqual(adjustments);
        expect((yield* readLiveUnits(testDb, accountId)).balance).toBe(convertToMicroUnits(balance));
        expect(yield* reconcileWrites(testDb)).toStrictEqual([]);
        expect(yield* reconcileWrites(deviceB)).toStrictEqual([]);
    });

const convergeDevicesWithLaterSplitOnA = (laterValue: number, splitDayOnB: string, splitValueOnB: number, laterUnits: number) =>
    Effect.gen(function* () {
        const { deviceB, cloud, accountId } = yield* bootstrapSplitDevices();

        yield* storeSplit(testDb, LATER_SPLIT_DAY, laterValue);
        yield* storeSplit(deviceB, splitDayOnB, splitValueOnB);
        yield* reconcile(testDb);
        yield* settleDevices(testDb, deviceB, cloud);
        yield* expectDevicesConverged({ deviceB, cloud, accountId }, [30, laterUnits], 40 * laterValue);
    });

const editBuyAfterHandCorrection = (value: number, handUnits: number, editedUnits: number) =>
    Effect.gen(function* () {
        const accountId = yield* seedHolding(testDb);

        yield* trade(testDb, accountId, 10, '2026-01-05', 250 / value);
        yield* storeSplit(testDb, SPLIT_DAY, value);
        yield* correctByHandOn(testDb, accountId, '2026-02-09', handUnits);
        yield* saveInEditor(testDb, yield* readId(testDb, "SELECT id FROM transactions WHERE title = 'Trade'"), accountId, editedUnits);
        yield* reconcile(testDb);

        expect((yield* readSplitAdjustments(testDb)).map(adjustment => adjustment.amount)).toStrictEqual([
            Math.abs(convertToMicroUnits(editedUnits * (value - 1) - handUnits))
        ]);
        expect((yield* readLiveUnits(testDb, accountId)).balance).toBe(convertToMicroUnits(editedUnits * value));
    });

const expectLiveAdjustment = (database: DB, units: number) =>
    Effect.gen(function* () {
        expect((yield* readSplitAdjustments(database)).map(adjustment => [adjustment.amount, adjustment.isDeleted])).toStrictEqual([
            [convertToMicroUnits(units), 0]
        ]);
    });

const storeJob = (fromDate: string, toDate: string, status: InstrumentMarketDataJobStatusEnum, isRefetch: boolean) =>
    testDb.$client.unsafe(
        `INSERT INTO instrument_market_data_jobs (instrument_id, quote_instrument_id, from_date, to_date, status, is_refetch, updated_at, completed_at) SELECT stock.id, dollar.id, '${fromDate}', '${toDate}', '${status}', ${Number(isRefetch)}, unixepoch(), unixepoch() FROM instruments stock, instruments dollar WHERE stock.code = 'YAHOO:${SYMBOL}' AND dollar.code = 'USD'`
    );

const archiveDrainedCorrectionBesideLaterAdjustment = (isScoped: boolean) =>
    Effect.gen(function* () {
        const accountId = yield* seedSplitHolding;
        const otherAccount = yield* new TestSeedService(testDb).account({
            title: 'Other',
            instrumentId: yield* readId(testDb, `SELECT id FROM instruments WHERE code = 'YAHOO:${SYMBOL}'`),
            type: AccountTypeEnum.STOCKS
        });

        yield* trade(testDb, otherAccount.id, 5, '2026-01-05', 500);
        yield* reconcile(testDb);
        yield* testDb
            .delete(InstrumentDailyMarketPriceEntityTable)
            .where(gt(InstrumentDailyMarketPriceEntityTable.priceDate, '2026-03-06'));
        yield* correctByHand(testDb, accountId, '2026-03-07', null);
        yield* correctByHand(testDb, otherAccount.id, '2026-03-20', null, 1);
        yield* storeJob('2026-01-01', '2026-03-07', InstrumentMarketDataJobStatusEnum.COMPLETED, false);
        yield* reconcile(testDb, isScoped ? [accountId] : null);

        expect((yield* readLiveUnits(testDb, accountId)).balance).toBe(convertToMicroUnits(40));
    });

const correctLaterSplitAfterOwnAdjustment = (externalSource: ExternalSourceEnum | null) =>
    Effect.gen(function* () {
        const accountId = yield* seedSplitHolding;

        yield* reconcile(testDb);
        yield* storeSplit(testDb, LATER_SPLIT_DAY, 10);
        yield* correctByHand(testDb, accountId, '2026-03-09', externalSource, 360);
        yield* reconcile(testDb);

        yield* expectLiveAdjustment(testDb, 30);
        expect((yield* readLiveUnits(testDb, accountId)).balance).toBe(convertToMicroUnits(400));
    });

describe('market-data/split-adjustment', () => {
    it.layer(makeTestDbLayer(null), { excludeTestServices: true })('split adjustments', it => {
        it.effect('counts the split before a sale at the same moment on the split day, so the position matches the balance', () =>
            Effect.gen(function* () {
                const accountId = yield* seedSaleAtSplitMoment;

                expect(yield* readLiveUnits(testDb, accountId)).toStrictEqual({
                    balance: convertToMicroUnits(20),
                    units: 20,
                    costBasis: 500
                });
            })
        );

        it.effect('accepts a backdated sale before the split while a sale at the split moment follows the split adjustment', () =>
            Effect.gen(function* () {
                const accountId = yield* seedSaleAtSplitMoment;

                yield* trade(testDb, accountId, -5, '2026-01-20', 500);

                expect(
                    yield* onSplitDevice(
                        testDb,
                        Effect.flatMap(AccountBalanceRepository, repository =>
                            repository.getMinimumLedgerBalanceFrom(accountId, at('2026-01-20'))
                        )
                    )
                ).toBe(convertToMicroUnits(5));
            })
        );

        it.effect('applies a split once, so the position units equal the account balance', () =>
            Effect.gen(function* () {
                const accountId = yield* seedSplitHolding;

                yield* reconcile(testDb);

                const adjustments = yield* readSplitAdjustments(testDb);

                expect(adjustments.map(({ amount, baseAmount, isDeleted }) => ({ amount, baseAmount, isDeleted }))).toStrictEqual([
                    { amount: convertToMicroUnits(30), baseAmount: 0, isDeleted: 0 }
                ]);
                expect(yield* readLiveUnits(testDb, accountId)).toStrictEqual({
                    balance: convertToMicroUnits(40),
                    units: 40,
                    costBasis: 1000
                });
            })
        );

        it.effect('reads the holding inside the transaction that writes its adjustment', () =>
            Effect.gen(function* () {
                const statements: string[] = [];

                yield* seedSplitHolding;
                yield* reconcile(yield* makeTestDatabase(testDb.$client, statement => statements.push(statement))).pipe(
                    Effect.provideService(Db.TransactionBoundary, effect =>
                        Effect.sync(() => statements.push('BEGIN')).pipe(Effect.andThen(effect))
                    )
                );

                expect(statements).toContain('BEGIN');
                expect(statements.findIndex(statement => statement.includes('"instrument_market_events"'))).toBeGreaterThan(
                    statements.indexOf('BEGIN')
                );
            })
        );

        it.effect('restores its archived entry while the adjustment stays live, and then writes nothing', () =>
            Effect.gen(function* () {
                const accountId = yield* seedSplitHolding;

                yield* reconcile(testDb);
                yield* testDb.$client.unsafe(
                    "UPDATE transaction_entries SET deleted_at = 1 WHERE transaction_id IN (SELECT id FROM transactions WHERE type = 'ADJUSTMENT')"
                );
                yield* refreshAllBalances(testDb);
                yield* reconcile(testDb);

                yield* expectLiveAdjustment(testDb, 30);
                expect(yield* readLiveUnits(testDb, accountId)).toStrictEqual({
                    balance: convertToMicroUnits(40),
                    units: 40,
                    costBasis: 1000
                });
                expect(yield* reconcileWrites(testDb)).toStrictEqual([]);
            })
        );

        it.effect('applies a split to an opening balance valued on a day with no stored price', () =>
            Effect.gen(function* () {
                const accountId = yield* seedHolding(testDb);

                yield* correctByHand(testDb, accountId, '2025-12-20', null, 10);
                yield* testDb.$client.unsafe(
                    `UPDATE transaction_entries SET base_instrument_id = (SELECT id FROM instruments WHERE code = 'USD'), base_exchange_rate = 100, base_amount = ${convertToMicroUnits(1000)} WHERE account_id = ${accountId}`
                );
                yield* storeSplit(testDb);
                yield* reconcile(testDb);

                yield* expectLiveAdjustment(testDb, 30);
                expect((yield* readLiveUnits(testDb, accountId)).balance).toBe(convertToMicroUnits(40));
            })
        );

        it.effect('moves its adjustment back to the split day when the row drifts off it, and then writes nothing', () =>
            Effect.gen(function* () {
                const accountId = yield* seedSplitHolding;

                yield* reconcile(testDb);
                yield* testDb.$client.unsafe(
                    `UPDATE transactions SET operated_at = ${at('2026-02-05').getTime() / 1000} WHERE type = 'ADJUSTMENT'`
                );
                yield* refreshAllBalances(testDb);
                yield* reconcile(testDb);

                yield* expectLiveAdjustment(testDb, 30);
                expect(yield* readId(testDb, "SELECT operated_at AS id FROM transactions WHERE type = 'ADJUSTMENT'")).toBe(
                    Date.parse(`${SPLIT_DAY}T00:00:00.000Z`) / 1000
                );
                expect((yield* readLiveUnits(testDb, accountId)).balance).toBe(convertToMicroUnits(40));
                expect(yield* reconcileWrites(testDb)).toStrictEqual([]);
            })
        );

        it.effect('writes nothing when it runs again', () =>
            Effect.gen(function* () {
                yield* seedSplitHolding;
                yield* reconcile(testDb);

                expect(yield* reconcileWrites(testDb)).toStrictEqual([]);
            })
        );

        it.effect('recognises a hand correction for a later split made on top of its own adjustment for an earlier one', () =>
            correctLaterSplitAfterOwnAdjustment(null)
        );

        it.effect('recognises an imported correction for a later split made on top of its own adjustment for an earlier one', () =>
            correctLaterSplitAfterOwnAdjustment(ExternalSourceEnum.CSV)
        );

        it.effect(
            'keeps managing its adjustment after the user saves it in the editor, and archives it once a statement records the split',
            () =>
                Effect.gen(function* () {
                    const accountId = yield* seedSplitHolding;

                    yield* reconcile(testDb);

                    yield* saveInEditor(
                        testDb,
                        yield* readId(testDb, "SELECT id FROM transactions WHERE type = 'ADJUSTMENT' AND title = ''"),
                        accountId
                    );
                    yield* trade(testDb, accountId, 2, '2026-01-20', 200, true);
                    yield* reconcile(testDb);

                    expect((yield* readSplitAdjustments(testDb)).map(adjustment => adjustment.amount)).toStrictEqual([
                        convertToMicroUnits(36)
                    ]);
                    expect((yield* readLiveUnits(testDb, accountId)).balance).toBe(convertToMicroUnits(48));

                    yield* correctByHand(testDb, accountId, SPLIT_DAY, ExternalSourceEnum.CSV, 36);
                    yield* reconcile(testDb);

                    expect((yield* readSplitAdjustments(testDb)).map(adjustment => adjustment.isDeleted)).toStrictEqual([1]);
                    expect((yield* readLiveUnits(testDb, accountId)).balance).toBe(convertToMicroUnits(48));
                })
        );

        it.effect('updates the adjustment in place when a buy is backdated before the split', () =>
            Effect.gen(function* () {
                const accountId = yield* seedSplitHolding;

                yield* reconcile(testDb);

                const [applied] = yield* readSplitAdjustments(testDb);

                yield* trade(testDb, accountId, 2, '2026-01-20', 200, true);
                yield* reconcile(testDb);

                expect(yield* readSplitAdjustments(testDb)).toEqual([{ ...applied, amount: convertToMicroUnits(36) }]);
                expect((yield* readLiveUnits(testDb, accountId)).units).toBe(48);
            })
        );

        it.effect('adds nothing to a holding the user already corrected by hand', () =>
            Effect.gen(function* () {
                const accountId = yield* seedSplitHolding;

                yield* correctByHand(testDb, accountId, '2026-02-09', null);
                yield* expectNoSplitAdjustment(accountId);
            })
        );

        it.effect('adds nothing for a backdated buy entered in post-split units', () =>
            Effect.gen(function* () {
                const accountId = yield* seedHolding(testDb);

                yield* trade(testDb, accountId, 40, '2026-01-05', 1000, true);
                yield* storeSplit(testDb);
                yield* expectNoSplitAdjustment(accountId);
            })
        );

        it.effect('removes its adjustment once an imported statement records the split', () =>
            Effect.gen(function* () {
                const accountId = yield* seedSplitHolding;

                yield* reconcile(testDb);
                yield* expectArchivedByStatement(accountId);
            })
        );

        it.effect('converges two devices that applied the same split offline on one adjustment', () =>
            Effect.gen(function* () {
                const { deviceB, cloud, accountId } = yield* bootstrapSplitDevices();

                yield* storeSplit(deviceB);
                yield* reconcile(testDb);
                yield* reconcile(deviceB);
                yield* settleDevices(testDb, deviceB, cloud);

                const adjustments = yield* readSplitAdjustments(testDb);

                expect(adjustments).toHaveLength(1);
                expect(yield* readSplitAdjustments(deviceB)).toEqual(adjustments);
                expect((yield* readLiveUnits(testDb, accountId)).balance).toBe(convertToMicroUnits(40));
                yield* expectBalancesConverged(deviceB);
            })
        );

        it.effect('keeps the synced adjustment on a device that has not stored the split yet', () =>
            Effect.gen(function* () {
                const { deviceB, cloud, accountId } = yield* bootstrapSplitDevices();

                yield* reconcile(testDb);
                yield* settleDevices(testDb, deviceB, cloud);

                expect(yield* readSplitAdjustments(deviceB)).toHaveLength(1);

                yield* storeSplit(deviceB);
                yield* reconcile(deviceB);
                yield* settleDevices(testDb, deviceB, cloud);

                expect((yield* readSplitAdjustments(deviceB)).map(adjustment => adjustment.amount)).toStrictEqual([
                    convertToMicroUnits(30)
                ]);
                expect((yield* readLiveUnits(testDb, accountId)).balance).toBe(convertToMicroUnits(40));
                yield* expectBalancesConverged(deviceB);
            })
        );

        it.effect('leaves the adjustment alone on a device missing the price that dates a backdated buy, so the pair converges', () =>
            Effect.gen(function* () {
                const { deviceB, cloud, accountId } = yield* bootstrapSplitDevices(false);

                yield* reconcile(testDb);
                yield* trade(testDb, accountId, 2, '2026-01-20', 200, true);
                yield* reconcile(testDb);
                yield* storeSplit(deviceB);
                yield* settleDevices(testDb, deviceB, cloud);
                yield* reconcile(deviceB);
                yield* settleDevices(testDb, deviceB, cloud);

                yield* expectOneLiveAdjustment(deviceB, 36);
                expect((yield* readLiveUnits(testDb, accountId)).units).toBe(48);
            })
        );

        it.effect('keeps a hand correction recognised after the user saves an earlier buy in the editor, so it writes nothing', () =>
            Effect.gen(function* () {
                const accountId = yield* correctByHandThenTradeLate(2, 200);

                yield* saveInEditor(
                    testDb,
                    yield* readId(testDb, "SELECT id FROM transactions WHERE title = 'Trade' ORDER BY id"),
                    accountId
                );

                expect(yield* reconcileWrites(testDb)).toStrictEqual([]);
                expect((yield* readLiveUnits(testDb, accountId)).balance).toBe(convertToMicroUnits(48));
            })
        );

        it.effect('applies a 1:10 reverse split, counting a backdated buy of unknown basis as bought before it', () =>
            Effect.gen(function* () {
                const accountId = yield* seedHolding(testDb);

                yield* trade(testDb, accountId, 100, '2026-01-05', 250);
                yield* trade(testDb, accountId, 5, '2026-01-20', 50, true);
                yield* storeSplit(testDb, SPLIT_DAY, 0.1);
                yield* reconcile(testDb);

                expect((yield* readSplitAdjustments(testDb)).map(adjustment => adjustment.amount)).toStrictEqual([
                    convertToMicroUnits(94.5)
                ]);
                expect(yield* readLiveUnits(testDb, accountId)).toStrictEqual({
                    balance: convertToMicroUnits(10.5),
                    units: 10.5,
                    costBasis: 300
                });
            })
        );

        it.effect('never writes a correction against the split when a backdated sale shrinks a hand correction', () =>
            Effect.gen(function* () {
                const accountId = yield* correctByHandThenTradeLate(-5, 300);

                expect(yield* readSplitAdjustments(testDb)).toStrictEqual([]);
                expect(yield* readLiveUnits(testDb, accountId)).toStrictEqual({
                    balance: convertToMicroUnits(35),
                    units: 35,
                    costBasis: 500
                });
            })
        );

        it.effect('holds a split back while the exchange rate that prices the stock on a trade day before it is not dated', () =>
            Effect.gen(function* () {
                const accountId = yield* seedSplitHolding;
                const euroId = yield* readId(testDb, "SELECT id FROM instruments WHERE code = 'EUR'");

                yield* testDb.delete(HistoricalExchangeRateEntityTable);
                yield* testDb.insert(HistoricalExchangeRateEntityTable).values({
                    sourceInstrumentId: yield* readId(testDb, "SELECT id FROM instruments WHERE code = 'USD'"),
                    targetInstrumentId: euroId,
                    rateDate: '2026-03-20',
                    rate: 0.9
                });
                yield* testDb.$client.unsafe('UPDATE settings SET default_instrument_id = ?', [euroId]);
                yield* testDb.update(TransactionEntryEntityTable).set({ baseInstrumentId: euroId });
                yield* reconcile(testDb);

                expect(yield* readSplitAdjustments(testDb)).toStrictEqual([]);
                expect((yield* readLiveUnits(testDb, accountId)).balance).toBe(convertToMicroUnits(10));
            })
        );

        it.effect('converges two devices that stored different splits, and neither writes again', () =>
            convergeDevicesWithLaterSplitOnA(10, LATER_SPLIT_DAY, 10, 360)
        );

        it.effect(
            'holds a split back while its price refetch is pending, so stale closes never archive the adjustment of another device',
            () =>
                Effect.gen(function* () {
                    const { deviceB, cloud } = yield* bootstrapSplitDevices();
                    const stockId = yield* readId(deviceB, `SELECT id FROM instruments WHERE code = 'YAHOO:${SYMBOL}'`);

                    yield* reconcile(testDb);
                    yield* settleDevices(testDb, deviceB, cloud);
                    yield* storeSplit(deviceB);
                    yield* deviceB
                        .update(InstrumentDailyMarketPriceEntityTable)
                        .set({ price: 100 })
                        .where(lt(InstrumentDailyMarketPriceEntityTable.priceDate, SPLIT_DAY));
                    yield* deviceB.insert(InstrumentMarketDataJobEntityTable).values({
                        instrumentId: stockId,
                        quoteInstrumentId: yield* readId(deviceB, "SELECT id FROM instruments WHERE code = 'USD'"),
                        fromDate: '2026-01-01',
                        toDate: '2026-03-31',
                        status: InstrumentMarketDataJobStatusEnum.PENDING,
                        isRefetch: true
                    });

                    expect(yield* reconcileWrites(deviceB)).toStrictEqual([]);
                    yield* expectLiveAdjustment(deviceB, 30);
                })
        );

        it.effect(
            'archives its adjustment for a hand correction on a day without a price once the market data drain completes through it',
            () =>
                Effect.gen(function* () {
                    const accountId = yield* seedSplitHolding;

                    yield* reconcile(testDb);
                    yield* testDb
                        .delete(InstrumentDailyMarketPriceEntityTable)
                        .where(gt(InstrumentDailyMarketPriceEntityTable.priceDate, '2026-03-06'));
                    yield* correctByHand(testDb, accountId, '2026-03-07', null);
                    yield* reconcile(testDb);

                    expect((yield* readLiveUnits(testDb, accountId)).balance).toBe(convertToMicroUnits(70));

                    yield* storeJob('2026-01-01', '2026-03-07', InstrumentMarketDataJobStatusEnum.COMPLETED, false);
                    yield* reconcile(testDb);
                    yield* expectOwnAdjustmentArchived(accountId);
                })
        );

        it.effect('archives its adjustment for a drained weekend correction while another account holds a later adjustment', () =>
            archiveDrainedCorrectionBesideLaterAdjustment(false)
        );

        it.effect('archives its adjustment for a drained weekend correction when reconciling only that account', () =>
            archiveDrainedCorrectionBesideLaterAdjustment(true)
        );

        it.effect(
            'holds a split back on a device lacking the later split while a hand correction follows it, so the devices converge',
            () =>
                Effect.gen(function* () {
                    const { deviceB, cloud, accountId } = yield* bootstrapSplitDevices(true, seedOpeningHolding(10, 4));

                    yield* storeSplit(deviceB);
                    yield* storeSplit(testDb, LATER_SPLIT_DAY, 10);
                    yield* reconcile(testDb);
                    yield* settleDevices(testDb, deviceB, cloud);
                    yield* correctByHand(testDb, accountId, '2026-03-09', null, 100);
                    yield* reconcile(testDb);
                    yield* settleDevices(testDb, deviceB, cloud);
                    yield* expectDevicesConverged({ deviceB, cloud, accountId }, [30, 260], 400);
                })
        );

        it.effect(
            'holds a split back on a device lacking the later split while an uncosted buy was backdated before it, so the devices converge',
            () =>
                Effect.gen(function* () {
                    const { deviceB, cloud, accountId } = yield* bootstrapSplitDevices(true, seedOpeningHolding(100, 0.5, 10));

                    yield* storeSplit(deviceB, SPLIT_DAY, 0.5);
                    yield* storeSplit(testDb, LATER_SPLIT_DAY, 2);
                    yield* reconcile(testDb);
                    yield* settleDevices(testDb, deviceB, cloud);
                    yield* expectDevicesConverged({ deviceB, cloud, accountId }, [50, 50], 110);
                })
        );

        it.effect('holds every stored split back on a device whose market data ends before a hand correction for a split it lacks', () =>
            Effect.gen(function* () {
                const { deviceB, cloud, accountId } = yield* bootstrapSplitDevices();

                yield* Effect.forEach([testDb, deviceB], database =>
                    database.$client.unsafe('UPDATE instrument_daily_market_prices SET price = 6.25, adjusted_price = 6.25')
                );
                yield* storeSplit(deviceB);
                yield* storeSplit(testDb, LATER_SPLIT_DAY, 2);
                yield* storeSplit(deviceB, LATER_SPLIT_DAY, 2);
                yield* reconcile(testDb);
                yield* settleDevices(testDb, deviceB, cloud);
                yield* storeSplit(testDb, '2026-04-02', 2);
                yield* storeJob('2026-01-01', '2026-04-30', InstrumentMarketDataJobStatusEnum.COMPLETED, false);
                yield* correctByHand(testDb, accountId, '2026-04-05', null, 80);
                yield* reconcile(testDb);
                yield* settleDevices(testDb, deviceB, cloud);
                yield* expectDevicesConverged({ deviceB, cloud, accountId }, [30, 40], 160);
            })
        );

        it.effect('closes a position whose late buy on the basis between two splits offsets an oversold earlier basis', () =>
            Effect.gen(function* () {
                const accountId = yield* seedHolding(testDb);

                yield* trade(testDb, accountId, 1, '2026-01-05', 100);
                yield* trade(testDb, accountId, 2, '2026-01-10', 100, true);
                yield* trade(testDb, accountId, -2, '2026-01-20', 200);
                yield* storeSplit(testDb, SPLIT_DAY, 2);
                yield* storeSplit(testDb, LATER_SPLIT_DAY, 2);
                yield* reconcile(testDb);

                expect((yield* readLiveUnits(testDb, accountId)).units).toBe(0);
                expect(yield* reconcileWrites(testDb)).toStrictEqual([]);
            })
        );

        it.effect('applies a split once a wider price refetch completes after a failed one, while the failure alone holds it back', () =>
            Effect.gen(function* () {
                yield* seedSplitHolding;
                yield* storeJob('2026-01-01', '2026-03-31', InstrumentMarketDataJobStatusEnum.FAILED, true);
                yield* reconcile(testDb);

                expect(yield* readSplitAdjustments(testDb)).toStrictEqual([]);

                yield* storeJob('2025-12-01', '2026-04-30', InstrumentMarketDataJobStatusEnum.COMPLETED, true);
                yield* reconcile(testDb);

                yield* expectLiveAdjustment(testDb, 30);
            })
        );

        it.effect(
            'holds a split back on a device whose market data ends before a later hand correction, until it stores the later split',
            () =>
                Effect.gen(function* () {
                    const { deviceB, cloud, accountId } = yield* bootstrapAppliedSplitDevices;
                    yield* deviceB
                        .delete(InstrumentDailyMarketPriceEntityTable)
                        .where(gte(InstrumentDailyMarketPriceEntityTable.priceDate, LATER_SPLIT_DAY));
                    yield* storeSplit(testDb, LATER_SPLIT_DAY, 10);
                    yield* correctByHand(testDb, accountId, '2026-03-09', null, 360);
                    yield* reconcile(testDb);
                    yield* settleDevices(testDb, deviceB, cloud);

                    expect(yield* reconcileWrites(deviceB)).toStrictEqual([]);
                    yield* expectLiveAdjustment(deviceB, 30);
                    yield* expectLiveAdjustment(testDb, 30);

                    yield* prepareDevice(deviceB);
                    yield* storeSplit(deviceB, LATER_SPLIT_DAY, 10);
                    yield* reconcile(deviceB);
                    yield* settleDevices(testDb, deviceB, cloud);

                    yield* expectLiveAdjustment(testDb, 30);
                    expect(yield* readSplitAdjustments(deviceB)).toEqual(yield* readSplitAdjustments(testDb));
                    expect((yield* readLiveUnits(testDb, accountId)).balance).toBe(convertToMicroUnits(400));
                    expect(yield* reconcileWrites(testDb)).toStrictEqual([]);
                    expect(yield* reconcileWrites(deviceB)).toStrictEqual([]);
                })
        );

        it.effect('keeps both of its adjustments on a device that stored only the earlier split, so neither device writes again', () =>
            convergeDevicesWithLaterSplitOnA(1.75, SPLIT_DAY, 4, 30)
        );

        it.effect('counts its top-up for a hand-corrected split as held, so a hand correction for the next split is recognised', () =>
            Effect.gen(function* () {
                const accountId = yield* correctByHandThenTradeLate(2, 200);

                yield* storeSplit(testDb, LATER_SPLIT_DAY, 10);
                yield* testDb
                    .update(InstrumentDailyMarketPriceEntityTable)
                    .set({ price: 2.5 })
                    .where(lt(InstrumentDailyMarketPriceEntityTable.priceDate, LATER_SPLIT_DAY));
                yield* correctByHand(testDb, accountId, '2026-03-09', null, 432);

                expect(yield* reconcileWrites(testDb)).toStrictEqual([]);
                expect((yield* readSplitAdjustments(testDb)).map(adjustment => adjustment.amount)).toStrictEqual([convertToMicroUnits(6)]);
                expect((yield* readLiveUnits(testDb, accountId)).balance).toBe(convertToMicroUnits(480));
            })
        );

        it.effect('tops up a hand correction for a split once the buy before it is edited to more units', () =>
            editBuyAfterHandCorrection(2, 10, 15)
        );

        it.effect('tops up a hand correction for a reverse split once the buy before it is edited to more units', () =>
            editBuyAfterHandCorrection(0.5, -5, 16)
        );

        it.effect('keeps one live entry under its derived id after an editor save races a reconcile on another device', () =>
            Effect.gen(function* () {
                const { deviceB, cloud, accountId } = yield* bootstrapSplitDevices();
                const liveEntrySyncIds = (database: DB) =>
                    queryRows(
                        database,
                        `SELECT e.sync_id AS syncId FROM transactions t JOIN transaction_entries e ON e.transaction_id = t.id
                        WHERE t.type = 'ADJUSTMENT' AND t.title = '' AND e.deleted_at IS NULL`
                    );

                yield* storeSplit(deviceB);
                yield* reconcile(testDb);
                yield* settleDevices(testDb, deviceB, cloud);

                const [applied] = yield* readSplitAdjustments(testDb);

                yield* saveInEditor(
                    testDb,
                    yield* readId(testDb, "SELECT id FROM transactions WHERE type = 'ADJUSTMENT' AND title = ''"),
                    accountId
                );
                yield* trade(
                    deviceB,
                    yield* readId(deviceB, `SELECT id FROM accounts WHERE title = '${SYMBOL}'`),
                    2,
                    '2026-01-20',
                    200,
                    true
                );
                yield* reconcile(deviceB);
                yield* pushDevice(deviceB, cloud);
                yield* pushDevice(testDb, cloud);
                yield* pullDevice(testDb, cloud, 'device-a');
                yield* pullDevice(deviceB, cloud, DEVICE_B);
                yield* reconcile(testDb);
                yield* reconcile(deviceB);
                yield* settleDevices(testDb, deviceB, cloud);

                expect(yield* liveEntrySyncIds(testDb)).toEqual([{ syncId: applied.entrySyncId }]);
                expect(yield* liveEntrySyncIds(deviceB)).toEqual([{ syncId: applied.entrySyncId }]);
                expect((yield* readLiveUnits(testDb, accountId)).balance).toBe(convertToMicroUnits(48));
                yield* expectBalancesConverged(deviceB);
            })
        );

        it.effect('reconciles both holdings when sync moves a trade from one to the other', () =>
            Effect.gen(function* () {
                const { deviceB, cloud } = yield* bootstrapSplitDevices();
                const target = yield* new TestSeedService(testDb).account({
                    title: `${SYMBOL} 2`,
                    instrumentId: yield* readId(testDb, `SELECT id FROM instruments WHERE code = 'YAHOO:${SYMBOL}'`),
                    type: AccountTypeEnum.STOCKS
                });

                yield* storeSplit(deviceB);
                yield* reconcile(testDb);
                yield* settleDevices(testDb, deviceB, cloud);
                yield* saveInEditor(testDb, yield* readId(testDb, "SELECT id FROM transactions WHERE title = 'Trade'"), target.id);
                yield* pushDevice(testDb, cloud);
                yield* pullWithAutomation(deviceB, cloud, DEVICE_B);

                expect((yield* readSplitAdjustments(deviceB)).map(adjustment => [adjustment.amount, adjustment.isDeleted])).toStrictEqual([
                    [convertToMicroUnits(30), 1],
                    [convertToMicroUnits(30), 0]
                ]);
                expect(
                    (yield* readLiveUnits(deviceB, yield* readId(deviceB, `SELECT id FROM accounts WHERE title = '${SYMBOL}'`))).balance
                ).toBe(0);
                yield* expectBalancesConverged(deviceB);
            })
        );

        it.effect('restores its archived adjustment under the same sync id on both devices once the hand correction is deleted', () =>
            Effect.gen(function* () {
                const { deviceB, cloud, accountId } = yield* bootstrapAppliedSplitDevices;

                const [applied] = yield* readSplitAdjustments(testDb);

                yield* correctByHand(testDb, accountId, '2026-02-09', null);
                yield* reconcile(testDb);
                yield* settleDevices(testDb, deviceB, cloud);

                expect((yield* readSplitAdjustments(deviceB)).map(adjustment => adjustment.isDeleted)).toStrictEqual([1]);

                const correctionId = yield* readId(testDb, "SELECT id FROM transactions WHERE title = 'Split'");

                yield* onSplitDevice(
                    testDb,
                    Effect.flatMap(TransactionService, service => service.deleteById(correctionId))
                );
                yield* reconcile(testDb);
                yield* settleDevices(testDb, deviceB, cloud);

                yield* expectOneLiveAdjustment(deviceB, 30);
                expect((yield* readSplitAdjustments(testDb)).map(adjustment => adjustment.syncId)).toStrictEqual([applied.syncId]);
                expect((yield* readLiveUnits(testDb, accountId)).balance).toBe(convertToMicroUnits(40));
            })
        );
    });

    it.layer(makeTestDbLayer(null), { excludeTestServices: true })('household', it => {
        it.effect('writes the split adjustment of a household-shared holding in the household zone on both devices', () =>
            Effect.gen(function* () {
                const { deviceB, clouds } = yield* startHousehold(SyncZoneRoleEnum.PARTICIPANT);
                const accountId = yield* seedSplitHolding;

                yield* uploadDevice(testDb, clouds);
                yield* shareAccount(testDb, accountId);
                yield* uploadDevice(testDb, clouds);
                expectNoRejections(yield* pullHousehold(deviceB, clouds, MEMBER_DEVICE));
                yield* prepareDevice(deviceB);
                yield* storeSplit(deviceB);
                yield* reconcile(testDb);
                yield* reconcile(deviceB);

                const liveZones = (database: DB) =>
                    queryRows(
                        database,
                        `SELECT t.sync_zone AS syncZone, e.sync_zone AS entrySyncZone FROM transactions t
                        JOIN transaction_entries e ON e.transaction_id = t.id WHERE t.type = 'ADJUSTMENT' AND t.title = '' AND t.deleted_at IS NULL`
                    );
                const householdAdjustment = [{ syncZone: HOUSEHOLD_SYNC_ZONE, entrySyncZone: HOUSEHOLD_SYNC_ZONE }];

                expect(yield* liveZones(testDb)).toEqual(householdAdjustment);
                expect(yield* liveZones(deviceB)).toEqual(householdAdjustment);

                yield* uploadDevice(testDb, clouds);
                expectNoRejections(yield* pullHousehold(deviceB, clouds, MEMBER_DEVICE));
                yield* reconcileDevice(deviceB);

                expect(yield* liveZones(deviceB)).toEqual(householdAdjustment);
                yield* expectLedgers(testDb, deviceB);
            })
        );
    });

    it.effect('stays archived for a phone that reads records of an older version', () =>
        Effect.gen(function* () {
            const [phone, tablet, later] = yield* openOwnDevices(['a1', 'a2', 'a3']);
            const accountId = yield* seedOwnSplit([phone, tablet]);

            yield* phone.publish();

            for (const { record, tag } of phone.zone.records.values()) {
                const { GONE: gone, ...units } = record.doc;

                if (record.recordType === 'Transaction' && isDefined(gone)) {
                    phone.zone.save({ ...record, doc: { ...units, GONE: [{ deletedAt: gone[0]['deletedAt'] }, gone[1]] } }, tag);
                }
            }

            yield* settleOwnDevices([phone, tablet, later]);
            yield* Effect.forEach([phone, tablet, later], ({ database }) =>
                Effect.gen(function* () {
                    expect((yield* readSplitAdjustments(database)).map(({ isDeleted }) => isDeleted)).toStrictEqual([1]);
                    expect((yield* readLiveUnits(database, accountId)).balance).toBe(convertToMicroUnits(40));
                })
            );
        })
    );

    it.effect('stays removed when its account is archived later and restored on another phone', () =>
        Effect.gen(function* () {
            const [phone, tablet] = yield* openOwnDevices(['a1', 'a2']);
            const accountId = yield* seedOwnSplit([phone, tablet]);

            yield* phone.run(`UPDATE accounts SET external_id = 'stock'`);
            yield* phone.run(`UPDATE transactions SET deleted_at = deleted_at - 100`);
            yield* phone.archive('stock');
            yield* settleOwnDevices([phone, tablet]);
            yield* tablet.restore('stock');
            yield* settleOwnDevices([phone, tablet]);
            yield* Effect.forEach([phone, tablet], ({ database }) =>
                Effect.gen(function* () {
                    expect((yield* readLiveUnits(database, accountId)).balance).toBe(convertToMicroUnits(40));
                })
            );
        })
    );
});
