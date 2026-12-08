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
    TransactionEntryTypeEnum,
    TransactionTypeEnum,
    TransactionEntryEntityTable,
    TransactionEntryPositionRepository,
    convertToMicroUnits
} from '@budgie/contracts';
import { BalanceAdjustmentService, SplitAdjustmentService, TransactionService } from '@budgie/ledger';
import { InstrumentDailyMarketPriceRepository, InstrumentMarketEventRepository, calculateInstrumentPosition } from '@budgie/market';
import { describe, expect, it } from '@effect/vitest';
import { eq } from 'drizzle-orm';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import {
    Db,
    DEVICE_B,
    FakeCloudTransport,
    MEMBER_DEVICE,
    TestSeedService,
    expectBalancesConverged,
    expectLedgers,
    expectNoRejections,
    makeTestDbLayer,
    pullDevice,
    pullHousehold,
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

const buy = (database: DB, accountId: number, units: number, day: string, cost: number, isEnteredLate = false) =>
    Effect.gen(function* () {
        const dollarId = yield* readId(database, "SELECT id FROM instruments WHERE code = 'USD'");
        const { entry } = yield* new TestSeedService(database).valuedIncome({
            accountId,
            amount: convertToMicroUnits(units),
            operatedAt: at(day),
            title: 'Buy',
            baseInstrumentId: dollarId,
            baseExchangeRate: cost / units,
            baseAmount: convertToMicroUnits(cost)
        });

        if (!isEnteredLate) {
            yield* database
                .update(TransactionEntryEntityTable)
                .set({ createdAt: at(day) })
                .where(eq(TransactionEntryEntityTable.id, entry.id));
        }

        yield* refreshAllBalances(database);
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

const reconcile = (database: DB) =>
    onSplitDevice(
        database,
        Effect.flatMap(SplitAdjustmentService, service => service.reconcile(null))
    );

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
         WHERE t.type = 'ADJUSTMENT' AND t.title = '' ORDER BY t.id`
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

    yield* buy(testDb, accountId, 10, '2026-01-05', 1000);
    yield* storeSplit(testDb);

    return accountId;
});

const expectNoSplitAdjustment = (accountId: number) =>
    Effect.gen(function* () {
        yield* reconcile(testDb);

        expect(yield* readSplitAdjustments(testDb)).toStrictEqual([]);
        expect((yield* readLiveUnits(testDb, accountId)).balance).toBe(convertToMicroUnits(40));
    });

const expectArchivedByStatement = (accountId: number) =>
    Effect.gen(function* () {
        yield* correctByHand(testDb, accountId, SPLIT_DAY, ExternalSourceEnum.CSV);
        yield* reconcile(testDb);

        expect((yield* readSplitAdjustments(testDb)).map(adjustment => adjustment.isDeleted)).toStrictEqual([1]);
        expect((yield* readLiveUnits(testDb, accountId)).balance).toBe(convertToMicroUnits(40));
    });

const bootstrapSplitDevices = (isPricedOnB = true) =>
    Effect.gen(function* () {
        const deviceB = yield* Db;
        const cloud = new FakeCloudTransport();

        yield* resetTestDb(deviceB);

        const accountId = yield* seedSplitHolding;

        yield* pushDevice(testDb, cloud);
        yield* pullDevice(deviceB, cloud, DEVICE_B);
        yield* prepareDevice(deviceB, isPricedOnB);

        return { deviceB, cloud, accountId };
    });

const expectOneLiveAdjustment = (deviceB: DB, amount: number) =>
    Effect.gen(function* () {
        const adjustments = yield* readSplitAdjustments(testDb);

        expect(adjustments.map(adjustment => [adjustment.amount, adjustment.isDeleted])).toStrictEqual([[convertToMicroUnits(amount), 0]]);
        expect(yield* readSplitAdjustments(deviceB)).toEqual(adjustments);
        yield* expectBalancesConverged(deviceB);
    });

const correctLaterSplitAfterOwnAdjustment = (externalSource: ExternalSourceEnum | null) =>
    Effect.gen(function* () {
        const accountId = yield* seedSplitHolding;

        yield* reconcile(testDb);
        yield* storeSplit(testDb, LATER_SPLIT_DAY, 10);
        yield* correctByHand(testDb, accountId, '2026-03-09', externalSource, 360);
        yield* reconcile(testDb);

        expect((yield* readSplitAdjustments(testDb)).map(adjustment => [adjustment.amount, adjustment.isDeleted])).toStrictEqual([
            [convertToMicroUnits(30), 0]
        ]);
        expect((yield* readLiveUnits(testDb, accountId)).balance).toBe(convertToMicroUnits(400));
    });

describe('market-data/split-adjustment', () => {
    it.layer(makeTestDbLayer(null), { excludeTestServices: true })('split adjustments', it => {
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

        it.effect('writes nothing when it runs again', () =>
            Effect.gen(function* () {
                const statements: string[] = [];

                yield* seedSplitHolding;
                yield* reconcile(testDb);
                yield* reconcile(yield* makeTestDatabase(testDb.$client, statement => statements.push(statement)));

                expect(statements.filter(statement => /^\s*(insert|update|delete)\b/iu.test(statement))).toStrictEqual([]);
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

                    const adjustmentId = yield* readId(testDb, "SELECT id FROM transactions WHERE type = 'ADJUSTMENT' AND title = ''");
                    const dollarId = yield* readId(testDb, "SELECT id FROM instruments WHERE code = 'USD'");

                    yield* onSplitDevice(
                        testDb,
                        Effect.flatMap(TransactionService, service =>
                            service.updateById(adjustmentId, {
                                title: '',
                                comment: 'Checked',
                                type: TransactionTypeEnum.ADJUSTMENT,
                                operatedAt: at(SPLIT_DAY),
                                fromAccountId: null,
                                toAccountId: accountId,
                                exchangeRate: 1,
                                tagIds: [],
                                entries: [
                                    {
                                        accountId,
                                        categoryId: null,
                                        mccCategoryId: null,
                                        amount: convertToMicroUnits(30),
                                        type: TransactionEntryTypeEnum.DEBIT,
                                        externalId: null,
                                        exchangeRate: 1,
                                        baseInstrumentId: dollarId,
                                        baseExchangeRate: 0,
                                        baseAmount: 0,
                                        toIban: null
                                    }
                                ]
                            })
                        )
                    );
                    yield* buy(testDb, accountId, 2, '2026-01-20', 200, true);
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

                yield* buy(testDb, accountId, 2, '2026-01-20', 200, true);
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

                yield* buy(testDb, accountId, 40, '2026-01-05', 1000, true);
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
                yield* buy(testDb, accountId, 2, '2026-01-20', 200, true);
                yield* reconcile(testDb);
                yield* storeSplit(deviceB);
                yield* settleDevices(testDb, deviceB, cloud);
                yield* reconcile(deviceB);
                yield* settleDevices(testDb, deviceB, cloud);

                yield* expectOneLiveAdjustment(deviceB, 36);
                expect((yield* readLiveUnits(testDb, accountId)).units).toBe(48);
            })
        );

        it.effect('restores its archived adjustment under the same sync id on both devices once the hand correction is deleted', () =>
            Effect.gen(function* () {
                const { deviceB, cloud, accountId } = yield* bootstrapSplitDevices();

                yield* storeSplit(deviceB);
                yield* reconcile(testDb);
                yield* settleDevices(testDb, deviceB, cloud);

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
});
