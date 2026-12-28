import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { BrokerageService } from '@app/brokerage/service/brokerage.service';
import { getSecurityTrade } from '@app/transaction/utils/get-security-trade.util';
import { sumEntryAmounts } from '@app/transaction/utils/sum-entry-amounts.util';
import { makeTestDatabase } from '@budgie-at/test-kit';
import {
    AccountBalanceRepository,
    Db,
    AccountRepository,
    ExternalSourceEnum,
    AccountTypeEnum,
    InstrumentMarketEventTypeEnum,
    InstrumentTypeEnum,
    LanguageEnum,
    SyncOutboxEntityTable,
    TransactionEntityTable,
    TransactionEntryEntityTable,
    TransactionEntryPositionRepository,
    TransactionEntryTypeEnum,
    TransactionRepository,
    TransactionTypeEnum,
    TransactionViewRepository,
    UserIconNameEnum,
    convertFromMicroUnits
} from '@budgie/contracts';
import {
    AccountArchiveService,
    AccountBalanceIncrementalService,
    AccountService,
    BalanceAdjustmentService,
    TransactionService
} from '@budgie/ledger';
import { InstrumentDailyMarketPriceRepository, InstrumentMarketEventRepository, calculateInstrumentPosition } from '@budgie/market';
import { describe, expect, it } from '@effect/vitest';
import { and, eq } from 'drizzle-orm';
import * as Effect from 'effect/Effect';

import { isDefined } from '@rnw-community/shared';

import {
    fetchAccountBalance,
    fetchBalanceAdjustments,
    fetchExpenseEntries,
    requireInstrument,
    seed,
    seedHistoricalRate,
    TestLayer
} from '../../harness';
import { createBrokerageWithBalance } from '../../harness/brokerage/create-brokerage-with-balance';
import { testDb } from '../../harness/scenario/test-db';

import type { SecurityTradeFormValues } from '@app/brokerage/constant/security-trade-form-schema.constant';

const LISTING = { symbol: 'BGTX', name: 'Budgie Example Holdings', exchange: 'E2E Exchange', type: InstrumentTypeEnum.EQUITY } as const;
const OTHER_LISTING = { ...LISTING, symbol: 'BGTY', name: 'Budgie Other Holdings' } as const;
const TRADE_DAY = new Date('2026-03-02T12:00:00.000Z');
const FUNDING_TITLE = 'Deposit';
const FUNDING_METADATA = { title: FUNDING_TITLE, externalSource: ExternalSourceEnum.BROKERAGE_FUNDING } as const;
const MARCH = (day: number) => new Date(`2026-03-${String(day).padStart(2, '0')}T12:00:00.000Z`);
const justBefore = (date: Date) => new Date(date.getTime() - 1_000);
const LEGACY_CASH_CREATED_AT = 1_794_548_699;
const fundingIds = Effect.map(
    testDb
        .select({ id: TransactionEntityTable.id })
        .from(TransactionEntityTable)
        .where(eq(TransactionEntityTable.externalSource, ExternalSourceEnum.BROKERAGE_FUNDING))
        .orderBy(TransactionEntityTable.id),
    rows => rows.map(row => row.id)
);
const replayFundingMigration = testDb.$client.unsafe(
    readFileSync(resolve(process.cwd(), '../../packages/app/drizzle/20261117202013_brokerage_funding_marker/migration.sql'), 'utf8')
).raw;

const findTradeIds = (securityId: number) =>
    Effect.map(testDb.select().from(TransactionEntryEntityTable).where(eq(TransactionEntryEntityTable.accountId, securityId)), entries =>
        entries.map(entry => entry.transactionId)
    );

const createBrokerage = createBrokerageWithBalance(0);

const createLegacyBrokerage = Effect.tap(createBrokerageWithBalance(800), ({ cash }) =>
    Effect.andThen(
        testDb.$client.unsafe(`UPDATE transactions SET created_at = ${LEGACY_CASH_CREATED_AT} WHERE to_account_id = ${cash.id}`).raw,
        testDb.$client.unsafe(`UPDATE accounts SET created_at = ${LEGACY_CASH_CREATED_AT} WHERE id = ${cash.id}`).raw
    )
);

const readTrade = (id: number) =>
    Effect.flatMap(TransactionViewRepository, repository => repository.getById(id, LanguageEnum.EN)).pipe(
        Effect.map(transaction => (isDefined(transaction) ? getSecurityTrade(transaction) : null))
    );

const buyTwentyOne = (price: number) =>
    Effect.flatMap(createBrokerage, brokerage =>
        Effect.map(
            brokerage.brokerageService.buy(
                brokerage.cash.integrationId ?? 0,
                LISTING,
                { quantity: 21, price, fee: 0, operatedAt: TRADE_DAY },
                FUNDING_TITLE
            ),
            securityId => ({ ...brokerage, securityId })
        )
    );

const readSecurityPosition = (securityId: number, quoteInstrumentId: number) =>
    Effect.gen(function* () {
        const accountRepository = yield* AccountRepository;
        const positionRepository = yield* TransactionEntryPositionRepository;
        const security = yield* accountRepository.findById(securityId);

        return calculateInstrumentPosition(
            yield* positionRepository.findInstrumentPositionEntries(security?.instrumentId ?? 0, quoteInstrumentId)
        );
    });

const editToBrokerTotal = (transactionId: number, securityId: number, quoteInstrumentId: number) =>
    Effect.gen(function* () {
        const brokerageService = yield* BrokerageService;

        yield* brokerageService.update(
            transactionId,
            { quantity: 21, price: 41.949, fee: 25.15, total: 906.08, operatedAt: TRADE_DAY },
            FUNDING_TITLE
        );

        return yield* readSecurityPosition(securityId, quoteInstrumentId);
    });

const expectSellMoveRejected = (brokerageService: BrokerageService['Service'], sellId: number, operatedAt: Date) =>
    Effect.gen(function* () {
        expect(
            yield* brokerageService.update(sellId, { quantity: 4, price: 125, fee: 0, operatedAt }, FUNDING_TITLE).pipe(Effect.flip)
        ).toMatchObject({ _tag: 'InsufficientSecurityHoldingError' });
    });

const expectTradeWhole = (transactionId: number, securityId: number, cashId: number) =>
    Effect.gen(function* () {
        const entries = (yield* fetchExpenseEntries(transactionId)).filter(entry => !isDefined(entry.deletedAt));

        expect(entries.some(entry => entry.accountId === securityId)).toBe(true);
        expect(entries.some(entry => entry.accountId === cashId)).toBe(true);
        expect(yield* readTrade(transactionId)).not.toBeNull();
    });

const setSyncId = (transactionId: number, syncId: string) =>
    testDb.update(TransactionEntityTable).set({ syncId }).where(eq(TransactionEntityTable.id, transactionId));

const setCreatedAt = (transactionId: number, createdAt: Date) =>
    testDb.update(TransactionEntityTable).set({ createdAt }).where(eq(TransactionEntityTable.id, transactionId));

const turnIntoTransfer = (transactionId: number, fromAccountId: number, toAccountId: number) =>
    Effect.flatMap(TransactionService, transactionService =>
        transactionService.updateById(transactionId, {
            title: LISTING.symbol,
            comment: '',
            type: TransactionTypeEnum.TRANSFER,
            exchangeRate: 1,
            operatedAt: MARCH(2),
            externalId: null,
            updatedBy: null,
            externalSource: ExternalSourceEnum.MANUAL,
            fromAccountId,
            toAccountId,
            tagIds: [],
            entries: [
                { accountId: fromAccountId, type: TransactionEntryTypeEnum.CREDIT },
                { accountId: toAccountId, type: TransactionEntryTypeEnum.DEBIT }
            ].map(entry => ({ ...entry, amount: 10, categoryId: null, mccCategoryId: null, exchangeRate: 1 }))
        })
    );

const buyTen = (price: number, operatedAt: Date) => ({ quantity: 10, price, fee: 0, operatedAt });

const sellTenOnMarchTwo = (brokerageService: BrokerageService['Service'], securityId: number) =>
    brokerageService.sell(securityId, { quantity: 10, price: 100, fee: 0, operatedAt: MARCH(2) }, FUNDING_TITLE);

const reconciledBalance = (brokerageService: BrokerageService['Service'], cashId: number) =>
    Effect.andThen(brokerageService.reconcileFunding(FUNDING_TITLE, [cashId]), fetchAccountBalance(cashId));

const createOtherCash = (instrumentId: number, integrationId: number | null) =>
    Effect.flatMap(AccountService, accountService =>
        accountService.create({
            title: 'Broker cash',
            type: AccountTypeEnum.STOCKS,
            icon: UserIconNameEnum.ChartLine,
            instrumentId,
            currentBalance: 0,
            includeInNetWorth: true,
            isActive: true,
            externalSource: ExternalSourceEnum.MANUAL,
            integrationId
        })
    );

const buyTenOnMarch = (day: number) =>
    Effect.gen(function* () {
        const brokerage = yield* createBrokerage;
        const securityId = yield* brokerage.brokerageService.buy(
            brokerage.cash.integrationId ?? 0,
            LISTING,
            buyTen(100, MARCH(day)),
            FUNDING_TITLE
        );

        return { ...brokerage, securityId };
    });

const createTradedBrokerage = Effect.gen(function* () {
    const brokerage = yield* createBrokerage;
    const securityId = yield* brokerage.brokerageService.buy(
        brokerage.cash.integrationId ?? 0,
        LISTING,
        buyTen(100, MARCH(2)),
        FUNDING_TITLE
    );

    yield* brokerage.brokerageService.sell(securityId, { quantity: 4, price: 125, fee: 0, operatedAt: MARCH(5) }, FUNDING_TITLE);

    const [buyId, sellId] = yield* findTradeIds(securityId);

    return { ...brokerage, securityId, buyId, sellId };
});

const buyBeforeStoredSplit = (
    trade: SecurityTradeFormValues,
    price: number,
    split: { readonly eventDate: string; readonly value: number }
) =>
    Effect.gen(function* () {
        const dollar = yield* requireInstrument('USD');

        yield* testDb.$client.unsafe('UPDATE settings SET default_instrument_id = ?', [dollar.id]);

        const brokerage = yield* createBrokerage;
        const securityId = yield* brokerage.brokerageService.buy(brokerage.cash.integrationId ?? 0, LISTING, trade, FUNDING_TITLE);
        const security = yield* (yield* AccountRepository).findById(securityId);
        const instrumentId = security?.instrumentId ?? 0;

        yield* testDb.$client.unsafe(
            "INSERT INTO instrument_market_data_jobs (instrument_id, quote_instrument_id, from_date, to_date, status) VALUES (?, ?, '2026-01-01', date('now'), 'COMPLETED')",
            [instrumentId, dollar.id]
        );

        yield* Effect.gen(function* () {
            yield* (yield* InstrumentDailyMarketPriceRepository).bulkUpsert(
                Array.from({ length: 90 }, (_day, index) => ({
                    instrumentId,
                    quoteInstrumentId: dollar.id,
                    priceDate: new Date(Date.UTC(2026, 0, 1 + index)).toISOString().slice(0, 10),
                    price,
                    adjustedPrice: price,
                    marketCap: null,
                    volume: null,
                    source: 'test'
                }))
            );
            yield* (yield* InstrumentMarketEventRepository).insertMissing([
                { instrumentId, type: InstrumentMarketEventTypeEnum.SPLIT, eventDate: split.eventDate, value: split.value, source: 'test' }
            ]);
        }).pipe(Effect.provide([InstrumentDailyMarketPriceRepository.layer, InstrumentMarketEventRepository.layer]));

        return { ...brokerage, securityId };
    });

const expectBackdatedSellRejected = (securityId: number) =>
    Effect.gen(function* () {
        const brokerageService = yield* BrokerageService;
        const trade = { quantity: 5, price: 100, fee: 0, operatedAt: new Date('2026-01-20T12:00:00.000Z') };

        expect(yield* brokerageService.sell(securityId, trade, FUNDING_TITLE).pipe(Effect.flip)).toMatchObject({
            _tag: 'InsufficientSecurityHoldingError'
        });
    });

const buyBeforeSplit = (soldAfterSplit: number) =>
    Effect.gen(function* () {
        const brokerage = yield* buyBeforeStoredSplit(buyTen(100, new Date('2026-01-05T12:00:00.000Z')), 25, {
            eventDate: '2026-02-02',
            value: 4
        });

        yield* brokerage.brokerageService.sell(
            brokerage.securityId,
            { quantity: soldAfterSplit, price: 25, fee: 0, operatedAt: new Date('2026-02-10T12:00:00.000Z') },
            FUNDING_TITLE
        );

        return brokerage;
    });

const editSellBeforeLaterBuy = (trade: SecurityTradeFormValues) =>
    Effect.gen(function* () {
        const { brokerageService, cash, sellId } = yield* createTradedBrokerage;

        yield* brokerageService.buy(
            cash.integrationId ?? 0,
            LISTING,
            { quantity: 2, price: 100, fee: 0, operatedAt: MARCH(11) },
            FUNDING_TITLE
        );
        yield* brokerageService.update(sellId, trade, FUNDING_TITLE);

        return cash;
    });

describe('market-data/brokerage-trades', () => {
    it.effect('buys and partly sells a security against brokerage cash with FIFO cost and realized return', () =>
        Effect.gen(function* () {
            const { dollar, brokerageService, cash } = yield* createBrokerage;
            const accountRepository = yield* AccountRepository;
            const positionRepository = yield* TransactionEntryPositionRepository;

            const balances = yield* AccountBalanceRepository;
            const homeRows = yield* balances.getHomeAccountRows(dollar.id);

            expect(homeRows.find(row => row.account.id === cash.id)).toMatchObject({
                account: { integrationId: cash.integrationId },
                integrationLabel: 'Broker',
                integrationProvider: ExternalSourceEnum.MANUAL
            });

            const securityId = yield* brokerageService.buy(
                cash.integrationId ?? 0,
                LISTING,
                {
                    quantity: 10,
                    price: 100,
                    fee: 5,
                    operatedAt: TRADE_DAY
                },
                FUNDING_TITLE
            );
            expect(
                yield* brokerageService
                    .sell(securityId, { quantity: 11, price: 125, fee: 0, operatedAt: TRADE_DAY }, FUNDING_TITLE)
                    .pipe(Effect.flip)
            ).toMatchObject({ _tag: 'InsufficientSecurityHoldingError' });
            expect(
                yield* brokerageService
                    .sell(securityId, { quantity: 1, price: 125, fee: 0, operatedAt: new Date('2026-03-01') }, FUNDING_TITLE)
                    .pipe(Effect.flip)
            ).toMatchObject({ _tag: 'InsufficientSecurityHoldingError' });
            expect(yield* fetchAccountBalance(securityId)).toBe(10_000_000);
            yield* brokerageService.sell(securityId, { quantity: 4, price: 125, fee: 0, operatedAt: TRADE_DAY }, FUNDING_TITLE);

            const security = yield* accountRepository.findById(securityId);
            const entries = yield* positionRepository.findInstrumentPositionEntries(security?.instrumentId ?? 0, dollar.id);

            expect(security).toMatchObject({ type: AccountTypeEnum.STOCKS, integrationId: cash.integrationId });
            expect(security?.instrument).toMatchObject({ type: InstrumentTypeEnum.EQUITY, symbol: 'BGTX', quoteInstrumentId: dollar.id });
            expect(yield* fetchAccountBalance(securityId)).toBe(6_000_000);
            expect(yield* fetchAccountBalance(cash.id)).toBe(500_000_000);
            expect(yield* fetchBalanceAdjustments(cash.id)).toEqual([
                { title: FUNDING_TITLE, amount: 1_005_000_000, type: TransactionEntryTypeEnum.DEBIT, operatedAt: justBefore(TRADE_DAY) }
            ]);
            expect(calculateInstrumentPosition(entries)).toEqual({
                amount: 6,
                costBasis: 603,
                averageCost: 100.5,
                realizedProfitLoss: 98
            });
            yield* brokerageService.sell(
                securityId,
                { quantity: 6, price: 125, fee: 0, operatedAt: new Date('2026-03-10') },
                FUNDING_TITLE
            );
            expect(
                yield* brokerageService
                    .sell(securityId, { quantity: 1, price: 125, fee: 0, operatedAt: new Date('2026-03-05') }, FUNDING_TITLE)
                    .pipe(Effect.flip)
            ).toMatchObject({ _tag: 'InsufficientSecurityHoldingError' });
            yield* brokerageService.buy(
                cash.integrationId ?? 0,
                LISTING,
                {
                    quantity: 2,
                    price: 100,
                    fee: 0,
                    operatedAt: new Date('2026-03-11')
                },
                FUNDING_TITLE
            );
            expect(yield* fetchAccountBalance(cash.id)).toBe(1_050_000_000);
            expect(yield* fetchBalanceAdjustments(cash.id)).toHaveLength(1);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('stores a sell with a fee as gross cash plus a fee entry, so the brokerage row shows gross proceeds and the fee as net', () =>
        Effect.gen(function* () {
            const { brokerageService, cash } = yield* createBrokerage;
            const securityId = yield* brokerageService.buy(
                cash.integrationId ?? 0,
                LISTING,
                {
                    quantity: 10,
                    price: 100,
                    fee: 0,
                    operatedAt: TRADE_DAY
                },
                FUNDING_TITLE
            );

            yield* brokerageService.sell(securityId, { quantity: 4, price: 125, fee: 3, operatedAt: TRADE_DAY }, FUNDING_TITLE);

            const [feeEntry] = yield* testDb
                .select()
                .from(TransactionEntryEntityTable)
                .where(eq(TransactionEntryEntityTable.type, TransactionEntryTypeEnum.FEE));
            const sellEntries = yield* fetchExpenseEntries(feeEntry.transactionId);
            const sellCashEntries = sellEntries.filter(entry => entry.accountId === cash.id);
            const fee = sumEntryAmounts(sellCashEntries.filter(entry => entry.type === TransactionEntryTypeEnum.FEE));

            expect(sellCashEntries.map(({ type, amount }) => ({ type, amount }))).toEqual(
                expect.arrayContaining([
                    { type: TransactionEntryTypeEnum.DEBIT, amount: 500_000_000 },
                    { type: TransactionEntryTypeEnum.FEE, amount: 3_000_000 }
                ])
            );
            expect(
                convertFromMicroUnits(sumEntryAmounts(sellCashEntries.filter(entry => entry.type !== TransactionEntryTypeEnum.FEE)))
            ).toBe(500);
            expect(convertFromMicroUnits(fee)).toBe(3);
            expect(yield* fetchAccountBalance(cash.id)).toBe(497_000_000);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('rounds trade cash and fee to cents before storing them', () =>
        Effect.gen(function* () {
            const { brokerageService, cash } = yield* createBrokerage;

            yield* brokerageService.buy(
                cash.integrationId ?? 0,
                LISTING,
                {
                    quantity: 21,
                    price: 43.1471,
                    fee: 25.157,
                    operatedAt: TRADE_DAY
                },
                FUNDING_TITLE
            );

            expect(yield* fetchAccountBalance(cash.id)).toBe(0);
            expect(yield* fetchBalanceAdjustments(cash.id)).toEqual([
                {
                    title: FUNDING_TITLE,
                    amount: 906_090_000 + 25_160_000,
                    type: TransactionEntryTypeEnum.DEBIT,
                    operatedAt: justBefore(TRADE_DAY)
                }
            ]);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('funds every dip of the cash account just in time, including a later unrelated expense', () =>
        Effect.gen(function* () {
            const { brokerageService, cash } = yield* createBrokerage;

            yield* seed.manualExpense({ accountId: cash.id, amount: 50_000_000, operatedAt: new Date('2026-03-10T12:00:00.000Z') });
            yield* brokerageService.buy(
                cash.integrationId ?? 0,
                LISTING,
                { quantity: 10, price: 10, fee: 0, operatedAt: TRADE_DAY },
                FUNDING_TITLE
            );

            expect(yield* fetchBalanceAdjustments(cash.id)).toEqual([
                { title: FUNDING_TITLE, amount: 100_000_000, type: TransactionEntryTypeEnum.DEBIT, operatedAt: justBefore(TRADE_DAY) },
                {
                    title: FUNDING_TITLE,
                    amount: 50_000_000,
                    type: TransactionEntryTypeEnum.DEBIT,
                    operatedAt: justBefore(new Date('2026-03-10T12:00:00.000Z'))
                }
            ]);
            expect(yield* fetchAccountBalance(cash.id)).toBe(0);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('edits a buy in place to the broker total so the cost basis matches and the cash stays funded', () =>
        Effect.gen(function* () {
            const { dollar, brokerageService, cash, securityId } = yield* buyTwentyOne(37.8571);
            const [buyId] = yield* findTradeIds(securityId);

            expect(yield* editToBrokerTotal(buyId, securityId, dollar.id)).toMatchObject({ amount: 21, costBasis: 906.08 });

            const tradeEntries = yield* fetchExpenseEntries(buyId);

            expect(tradeEntries.map(({ accountId, type, amount }) => ({ accountId, type, amount }))).toEqual(
                expect.arrayContaining([
                    { accountId: cash.id, type: TransactionEntryTypeEnum.CREDIT, amount: 880_930_000 },
                    { accountId: cash.id, type: TransactionEntryTypeEnum.FEE, amount: 25_150_000 },
                    { accountId: securityId, type: TransactionEntryTypeEnum.DEBIT, amount: 21_000_000 }
                ])
            );
            expect(yield* fetchAccountBalance(securityId)).toBe(21_000_000);
            expect(yield* fetchAccountBalance(cash.id)).toBe(0);

            yield* brokerageService.sell(
                securityId,
                { quantity: 10, price: 50, fee: 0, operatedAt: new Date('2026-03-10') },
                FUNDING_TITLE
            );
            expect(
                yield* brokerageService
                    .update(buyId, { quantity: 5, price: 40, fee: 0, operatedAt: TRADE_DAY }, FUNDING_TITLE)
                    .pipe(Effect.flip)
            ).toMatchObject({ _tag: 'InsufficientSecurityHoldingError' });
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('recognises a buy whose cash leg is missing as a trade and repairs it on edit to the broker total', () =>
        Effect.gen(function* () {
            const { dollar, cash, securityId } = yield* buyTwentyOne(0.01);
            const [buyId] = yield* findTradeIds(securityId);

            yield* testDb
                .delete(TransactionEntryEntityTable)
                .where(and(eq(TransactionEntryEntityTable.transactionId, buyId), eq(TransactionEntryEntityTable.accountId, cash.id)));

            expect(yield* readTrade(buyId)).toMatchObject({ isBuy: true, cashInstrument: { id: dollar.id }, quantity: 21_000_000, fee: 0 });

            expect(yield* editToBrokerTotal(buyId, securityId, dollar.id)).toMatchObject({ amount: 21, costBasis: 906.08 });
            expect(yield* readTrade(buyId)).toMatchObject({ isBuy: true, fee: 25_150_000, cashFlow: -906_080_000 });
            expect(yield* fetchAccountBalance(securityId)).toBe(21_000_000);
            expect(yield* fetchAccountBalance(cash.id)).toBe(0);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('edits a buy whose cash account was archived by restoring that account even when another cash account is active', () =>
        Effect.gen(function* () {
            const { dollar, cash, securityId } = yield* buyTwentyOne(37.8571);
            const accountArchiveService = yield* AccountArchiveService;
            const accountRepository = yield* AccountRepository;
            const [buyId] = yield* findTradeIds(securityId);

            yield* accountArchiveService.archiveById(cash.id);

            const otherCash = yield* createOtherCash(dollar.id, cash.integrationId);

            expect(yield* readTrade(buyId)).toMatchObject({ isBuy: true, cashInstrument: { id: dollar.id }, quantity: 21_000_000 });
            expect(yield* editToBrokerTotal(buyId, securityId, dollar.id)).toMatchObject({ amount: 21, costBasis: 906.08 });
            expect(yield* accountRepository.findById(cash.id)).toMatchObject({ id: cash.id, deletedAt: null });
            expect(
                (yield* fetchExpenseEntries(buyId))
                    .filter(entry => entry.accountId !== securityId)
                    .map(({ accountId, type, amount }) => ({ accountId, type, amount }))
            ).toEqual([
                { accountId: cash.id, type: TransactionEntryTypeEnum.CREDIT, amount: 880_930_000 },
                { accountId: cash.id, type: TransactionEntryTypeEnum.FEE, amount: 25_150_000 }
            ]);
            expect(yield* readTrade(buyId)).toMatchObject({ fee: 25_150_000, cashFlow: -906_080_000 });
            expect(yield* fetchAccountBalance(securityId)).toBe(21_000_000);
            expect(yield* fetchAccountBalance(cash.id)).toBe(0);
            expect(yield* fetchAccountBalance(otherCash.id)).toBe(0);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('edits a sell whose security account was archived by restoring that security account', () =>
        Effect.gen(function* () {
            const { brokerageService, cash, securityId, sellId } = yield* createTradedBrokerage;
            const accountArchiveService = yield* AccountArchiveService;
            const accountRepository = yield* AccountRepository;

            yield* accountArchiveService.archiveById(securityId);
            yield* brokerageService.update(sellId, { quantity: 4, price: 150, fee: 0, operatedAt: MARCH(5) }, FUNDING_TITLE);

            expect(yield* accountRepository.findById(securityId)).toMatchObject({ id: securityId, deletedAt: null });
            expect((yield* fetchExpenseEntries(sellId)).map(({ accountId, type, amount }) => ({ accountId, type, amount }))).toEqual(
                expect.arrayContaining([
                    { accountId: securityId, type: TransactionEntryTypeEnum.CREDIT, amount: 4_000_000 },
                    { accountId: cash.id, type: TransactionEntryTypeEnum.DEBIT, amount: 600_000_000 }
                ])
            );
            expect(yield* fetchAccountBalance(securityId)).toBe(6_000_000);
            expect(yield* fetchAccountBalance(cash.id)).toBe(600_000_000);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('rejects an edited date that leaves the holding negative in between', () =>
        Effect.gen(function* () {
            const { brokerageService, securityId, buyId, sellId } = yield* createTradedBrokerage;

            expect(
                yield* brokerageService
                    .update(buyId, { quantity: 10, price: 100, fee: 0, operatedAt: MARCH(8) }, FUNDING_TITLE)
                    .pipe(Effect.flip)
            ).toMatchObject({ _tag: 'InsufficientSecurityHoldingError' });
            yield* expectSellMoveRejected(brokerageService, sellId, MARCH(1));
            expect(yield* fetchAccountBalance(securityId)).toBe(6_000_000);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('moves the funding with a buy moved earlier instead of duplicating it', () =>
        Effect.gen(function* () {
            const { brokerageService, cash } = yield* createBrokerage;
            const balances = yield* AccountBalanceRepository;
            const securityId = yield* brokerageService.buy(cash.integrationId ?? 0, LISTING, buyTen(10, MARCH(2)), FUNDING_TITLE);
            const [buyId] = yield* findTradeIds(securityId);
            const cashBefore = yield* fetchAccountBalance(cash.id);

            yield* brokerageService.update(buyId, buyTen(10, MARCH(1)), FUNDING_TITLE);

            expect(yield* fetchAccountBalance(cash.id)).toBe(cashBefore);
            expect(yield* balances.getMinimumLedgerBalanceFrom(cash.id, new Date('2026-02-28'))).toBeGreaterThanOrEqual(0);
            expect(yield* fetchBalanceAdjustments(cash.id)).toEqual([
                { title: FUNDING_TITLE, amount: 100_000_000, type: TransactionEntryTypeEnum.DEBIT, operatedAt: justBefore(MARCH(1)) }
            ]);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('re-plans the funding of a buy moved earlier across an existing dip without inventing withdrawals', () =>
        Effect.gen(function* () {
            const { brokerageService, cash } = yield* createBrokerage;
            const balanceAdjustmentService = yield* BalanceAdjustmentService;
            const securityId = yield* brokerageService.buy(cash.integrationId ?? 0, LISTING, buyTen(10, MARCH(2)), FUNDING_TITLE);
            const [buyId] = yield* findTradeIds(securityId);

            yield* seed.manualExpense({ accountId: cash.id, amount: 50_000_000, operatedAt: new Date('2026-03-01T18:00:00.000Z') });
            yield* balanceAdjustmentService.create(cash.id, 50_000_000, new Date('2026-03-01T20:00:00.000Z'), 'Refill');
            yield* brokerageService.update(buyId, buyTen(15, MARCH(1)), FUNDING_TITLE);

            expect(yield* fetchAccountBalance(cash.id)).toBe(50_000_000);
            expect(yield* fetchBalanceAdjustments(cash.id)).toEqual(
                expect.arrayContaining([
                    { title: FUNDING_TITLE, amount: 150_000_000, type: TransactionEntryTypeEnum.DEBIT, operatedAt: justBefore(MARCH(1)) },
                    {
                        title: FUNDING_TITLE,
                        amount: 50_000_000,
                        type: TransactionEntryTypeEnum.DEBIT,
                        operatedAt: justBefore(new Date('2026-03-01T18:00:00.000Z'))
                    },
                    {
                        title: 'Refill',
                        amount: 50_000_000,
                        type: TransactionEntryTypeEnum.DEBIT,
                        operatedAt: new Date('2026-03-01T20:00:00.000Z')
                    }
                ])
            );
            expect(yield* fetchBalanceAdjustments(cash.id)).toHaveLength(3);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('keeps the cash funded between the dates when a sell moves later', () =>
        Effect.gen(function* () {
            const cash = yield* editSellBeforeLaterBuy({ quantity: 4, price: 125, fee: 0, operatedAt: MARCH(20) });
            const balances = yield* AccountBalanceRepository;

            expect(yield* fetchAccountBalance(cash.id)).toBe(500_000_000);
            expect(yield* balances.getMinimumLedgerBalanceFrom(cash.id, MARCH(2))).toBe(0);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('funds a later buy when an edited sell receives less', () =>
        Effect.gen(function* () {
            const cash = yield* editSellBeforeLaterBuy({ quantity: 4, price: 25, fee: 0, total: 100, operatedAt: MARCH(5) });
            const balances = yield* AccountBalanceRepository;

            expect(yield* balances.getMinimumLedgerBalanceFrom(cash.id, MARCH(2))).toBe(0);
            expect(yield* fetchBalanceAdjustments(cash.id)).toEqual(
                expect.arrayContaining([
                    {
                        title: FUNDING_TITLE,
                        amount: 100_000_000,
                        type: TransactionEntryTypeEnum.DEBIT,
                        operatedAt: justBefore(MARCH(11))
                    }
                ])
            );
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect.each([
        { name: 'active', isArchived: false },
        { name: 'archived', isArchived: true }
    ])('edits a trade funded from an $name non-brokerage account without inventing a deposit', ({ isArchived }) =>
        Effect.gen(function* () {
            const { dollar, brokerageService, cash } = yield* createBrokerage;
            const accountArchiveService = yield* AccountArchiveService;
            const accountRepository = yield* AccountRepository;
            const securityId = yield* brokerageService.buy(
                cash.integrationId ?? 0,
                LISTING,
                { quantity: 1, price: 100, fee: 0, operatedAt: MARCH(2) },
                FUNDING_TITLE
            );
            const bank = yield* seed.account({ title: 'Bank', instrumentId: dollar.id });
            const transfer = yield* seed.directTransfer({
                exchangeRate: 1,
                operatedAt: MARCH(3),
                sourceAccountId: bank.id,
                sourceAmount: 500_000_000,
                sourceEntryExchangeRate: 1,
                targetAccountId: securityId,
                targetAmount: 5_000_000,
                toIban: null
            });

            if (isArchived) {
                yield* accountArchiveService.archiveById(bank.id);
            }

            yield* brokerageService.update(
                transfer.id,
                { quantity: 5, price: 120, fee: 0, total: 600, operatedAt: MARCH(3) },
                FUNDING_TITLE
            );

            expect(yield* fetchBalanceAdjustments(bank.id)).toEqual([]);
            expect(yield* fetchBalanceAdjustments(cash.id)).toHaveLength(1);
            expect(yield* fetchAccountBalance(bank.id)).toBe(-600_000_000);
            expect(yield* accountRepository.findById(bank.id)).toMatchObject({ id: bank.id, deletedAt: null });
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('resizes the single funding deposit when a buy price is edited up and down', () =>
        Effect.gen(function* () {
            const { brokerageService, cash } = yield* createBrokerage;
            const securityId = yield* brokerageService.buy(cash.integrationId ?? 0, LISTING, buyTen(100, MARCH(2)), FUNDING_TITLE);
            const [buyId] = yield* findTradeIds(securityId);
            const expectFunding = (amount: number) =>
                Effect.gen(function* () {
                    expect(yield* fetchBalanceAdjustments(cash.id)).toEqual([
                        { title: FUNDING_TITLE, amount, type: TransactionEntryTypeEnum.DEBIT, operatedAt: justBefore(MARCH(2)) }
                    ]);
                    expect(yield* fetchAccountBalance(cash.id)).toBe(0);
                });

            yield* brokerageService.update(buyId, buyTen(120, MARCH(2)), FUNDING_TITLE);
            yield* expectFunding(1_200_000_000);
            yield* brokerageService.update(buyId, buyTen(80, MARCH(2)), FUNDING_TITLE);
            yield* expectFunding(800_000_000);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('values missing deposits on their own UTC days and keeps the repaired transaction IDs', () =>
        Effect.gen(function* () {
            const { brokerageService, cash, dollar } = yield* createBrokerage;
            const euro = yield* requireInstrument('EUR');
            const adjustments = yield* BalanceAdjustmentService;

            yield* testDb.$client.unsafe('UPDATE settings SET default_instrument_id = ?', [euro.id]);
            yield* seedHistoricalRate(dollar.id, euro.id, '2026-03-01', 0.8);
            yield* seedHistoricalRate(dollar.id, euro.id, '2026-03-02', 0.9);
            yield* adjustments.create(cash.id, -20_000_000, MARCH(2));
            yield* adjustments.create(cash.id, -10_000_000, new Date('2026-03-02T00:00:00Z'));

            expect(yield* reconciledBalance(brokerageService, cash.id)).toBe(0);
            const ids = yield* fundingIds;

            expect(yield* Effect.forEach(ids, fetchExpenseEntries)).toMatchObject([
                [{ amount: 10_000_000, baseInstrumentId: euro.id, baseExchangeRate: 0.8, baseAmount: 8_000_000 }],
                [{ amount: 20_000_000, baseInstrumentId: euro.id, baseExchangeRate: 0.9, baseAmount: 18_000_000 }]
            ]);
            yield* brokerageService.reconcileFunding(FUNDING_TITLE);
            expect(yield* fundingIds).toEqual(ids);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('skips the write transaction for an empty funding batch', () =>
        Effect.gen(function* () {
            const { cash } = yield* createBrokerage;
            const adjustments = yield* BalanceAdjustmentService;

            yield* adjustments
                .createManyFromSource(cash.id, [], FUNDING_METADATA)
                .pipe(Effect.provideService(Db.TransactionBoundary, () => Effect.die('Unexpected funding transaction')));
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('splits funding history at gaps over 31 UTC days without reordering deposits', () =>
        Effect.gen(function* () {
            const { cash, dollar } = yield* createBrokerage;
            const euro = yield* requireInstrument('EUR');
            const adjustments = yield* BalanceAdjustmentService;
            const balances = yield* AccountBalanceIncrementalService;
            const ranges: unknown[][] = [];
            const database = yield* makeTestDatabase(testDb.$client, (statement, parameters) => {
                if (statement.includes('"historical_exchange_rates"') && statement.includes('>=') && isDefined(parameters)) {
                    ranges.push(parameters.slice(-2));
                }
            });

            yield* testDb.$client.unsafe('UPDATE settings SET default_instrument_id = ?', [euro.id]);
            yield* seedHistoricalRate(dollar.id, euro.id, '2018-01-01', 0.7);
            yield* seedHistoricalRate(dollar.id, euro.id, '2018-01-02', 0.75);
            yield* seedHistoricalRate(dollar.id, euro.id, '2026-01-01', 0.8);
            yield* seedHistoricalRate(dollar.id, euro.id, '2026-02-01', 0.82);
            yield* seedHistoricalRate(dollar.id, euro.id, '2026-02-02', 0.85);
            yield* seedHistoricalRate(dollar.id, euro.id, '2026-03-06', 0.9);

            yield* adjustments
                .createManyFromSource(
                    cash.id,
                    [
                        { amount: 100, operatedAt: new Date('2026-01-01T00:01:00Z') },
                        { amount: 200, operatedAt: new Date('2026-02-01T23:59:00Z') },
                        { amount: 300, operatedAt: new Date('2026-02-02T23:59:00Z') },
                        { amount: 400, operatedAt: new Date('2026-03-06T00:01:00Z') },
                        { amount: 500, operatedAt: new Date('2018-01-02T00:00:00Z') },
                        { amount: 600, operatedAt: new Date('2018-01-01T00:00:00Z') }
                    ],
                    FUNDING_METADATA
                )
                .pipe(Effect.provideService(Db, database));
            yield* balances.updateBalancesByAccountIds([cash.id]);

            expect(ranges).toEqual([
                ['2026-01-01', '2026-02-02'],
                ['2026-03-06', '2026-03-06'],
                ['2018-01-01', '2018-01-02']
            ]);
            const entries = yield* Effect.forEach(yield* fundingIds, fetchExpenseEntries);

            expect(entries.flat().map(entry => entry.baseAmount)).toEqual([80, 164, 255, 360, 375, 420]);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('rolls back earlier funding groups and sync writes when the second entry fails', () =>
        Effect.gen(function* () {
            const { cash } = yield* createBrokerage;
            const adjustments = yield* BalanceAdjustmentService;
            const outbox = testDb.select().from(SyncOutboxEntityTable).orderBy(SyncOutboxEntityTable.id);
            const before = yield* outbox;

            yield* testDb.$client.unsafe(
                `CREATE TEMP TRIGGER reject_second_funding BEFORE INSERT ON transaction_entries
                 WHEN EXISTS (SELECT 1 FROM transaction_entries WHERE account_id = NEW.account_id)
                 BEGIN SELECT RAISE(ABORT, 'second funding entry failed'); END`
            );
            const failure = yield* adjustments
                .createManyFromSource(
                    cash.id,
                    [
                        { amount: 10_000_000, operatedAt: MARCH(1) },
                        { amount: 20_000_000, operatedAt: new Date('2026-05-01T12:00:00Z') }
                    ],
                    FUNDING_METADATA
                )
                .pipe(Effect.flip);
            yield* testDb.$client.unsafe('DROP TRIGGER reject_second_funding');

            expect(failure._tag).toBe('DbError');
            expect(yield* fundingIds).toEqual([]);
            expect(yield* findTradeIds(cash.id)).toEqual([]);
            expect(yield* outbox).toEqual(before);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('drops the funding of a deleted buy on the next reconciliation', () =>
        Effect.gen(function* () {
            const { brokerageService, cash } = yield* createBrokerage;
            const transactionService = yield* TransactionService;
            const securityId = yield* brokerageService.buy(cash.integrationId ?? 0, LISTING, buyTen(100, MARCH(2)), FUNDING_TITLE);
            const [buyId] = yield* findTradeIds(securityId);

            yield* transactionService.deleteById(buyId);
            yield* brokerageService.reconcileFunding(FUNDING_TITLE);

            expect(yield* fetchBalanceAdjustments(cash.id)).toEqual([]);
            expect(yield* fetchAccountBalance(cash.id)).toBe(0);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('repairs a legacy brokerage with an opening balance and stacked funding into one deposit before the backdated buy', () =>
        Effect.gen(function* () {
            const { brokerageService, cash } = yield* createLegacyBrokerage;
            const balanceAdjustmentService = yield* BalanceAdjustmentService;
            const transactionRepository = yield* TransactionRepository;

            yield* brokerageService.buy(
                cash.integrationId ?? 0,
                LISTING,
                { quantity: 21, price: 43.1471, fee: 25.157, operatedAt: TRADE_DAY },
                FUNDING_TITLE
            );
            yield* Effect.forEach(yield* fundingIds, id => transactionRepository.deleteById(id), { discard: true });
            const stackedId = yield* balanceAdjustmentService.create(cash.id, 570_000, justBefore(TRADE_DAY), FUNDING_TITLE);
            yield* testDb.$client.unsafe(
                `UPDATE transactions SET created_at = (SELECT MAX(created_at) FROM transaction_entries WHERE account_id = ${cash.id} AND type = '${TransactionEntryTypeEnum.FEE}') WHERE id = ${stackedId}`
            ).raw;
            yield* replayFundingMigration;
            expect(yield* fundingIds).toHaveLength(2);

            yield* brokerageService.reconcileFunding(FUNDING_TITLE);
            const repairedIds = yield* fundingIds;
            yield* brokerageService.reconcileFunding(FUNDING_TITLE);

            expect(yield* fundingIds).toEqual(repairedIds);
            expect(yield* fetchBalanceAdjustments(cash.id)).toEqual([
                { title: FUNDING_TITLE, amount: 931_250_000, type: TransactionEntryTypeEnum.DEBIT, operatedAt: justBefore(TRADE_DAY) }
            ]);
            expect(yield* fetchAccountBalance(cash.id)).toBe(0);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('keeps an opening balance of a brokerage created outside the starting-balance release as user money', () =>
        Effect.gen(function* () {
            const { cash } = yield* createBrokerageWithBalance(800);

            yield* replayFundingMigration;

            expect(yield* fundingIds).toEqual([]);
            expect(yield* fetchAccountBalance(cash.id)).toBe(800_000_000);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect.each([
        { name: 'no trade', tradeDay: null },
        { name: 'only a later trade', tradeDay: new Date(Date.now() + 86_400_000) }
    ])('keeps a legacy opening balance with $name as user money', ({ tradeDay }) =>
        Effect.gen(function* () {
            const { brokerageService, cash } = yield* createLegacyBrokerage;

            if (isDefined(tradeDay)) {
                yield* brokerageService.buy(cash.integrationId ?? 0, LISTING, buyTen(50, tradeDay), FUNDING_TITLE);
            }

            yield* replayFundingMigration;

            expect(yield* fundingIds).toEqual([]);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('keeps earlier funding deposits untouched when a later buy needs its own', () =>
        Effect.gen(function* () {
            const { brokerageService, cash } = yield* createBrokerage;

            yield* brokerageService.buy(cash.integrationId ?? 0, LISTING, buyTen(100, MARCH(2)), FUNDING_TITLE);
            const earlierIds = yield* fundingIds;
            yield* brokerageService.buy(cash.integrationId ?? 0, LISTING, buyTen(100, MARCH(11)), FUNDING_TITLE);

            expect(yield* fundingIds).toEqual([...earlierIds, expect.any(Number)]);
            expect(yield* fetchAccountBalance(cash.id)).toBe(0);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('keeps a user deposit made at the same moment as a buy but saved separately', () =>
        Effect.gen(function* () {
            const { brokerageService, cash } = yield* createBrokerage;
            const balanceAdjustmentService = yield* BalanceAdjustmentService;
            const depositId = yield* balanceAdjustmentService.create(cash.id, 2_000_000_000, TRADE_DAY, 'Top up');

            yield* brokerageService.buy(cash.integrationId ?? 0, LISTING, buyTen(100, TRADE_DAY), FUNDING_TITLE);
            yield* testDb.$client.unsafe(`UPDATE transactions SET created_at = created_at - 100 WHERE id = ${depositId}`).raw;
            yield* replayFundingMigration;

            expect(yield* fundingIds).toEqual([]);
            expect(yield* fetchAccountBalance(cash.id)).toBe(1_000_000_000);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('hands a hand-edited funding deposit to the user and funds the remaining dip', () =>
        Effect.gen(function* () {
            const { brokerageService, cash } = yield* createBrokerage;
            const transactionService = yield* TransactionService;

            yield* brokerageService.buy(cash.integrationId ?? 0, LISTING, buyTen(100, MARCH(2)), FUNDING_TITLE);
            const [fundingId] = yield* fundingIds;
            yield* transactionService.updateById(fundingId, {
                type: TransactionTypeEnum.ADJUSTMENT,
                fromAccountId: null,
                toAccountId: cash.id,
                tagIds: [],
                entries: [{ accountId: cash.id, type: TransactionEntryTypeEnum.DEBIT, amount: 400, categoryId: null, mccCategoryId: null }]
            });
            yield* brokerageService.adoptFunding(fundingId, FUNDING_TITLE);

            expect(yield* fundingIds).not.toContain(fundingId);
            expect(yield* fetchBalanceAdjustments(cash.id)).toEqual(
                expect.arrayContaining([
                    { title: FUNDING_TITLE, amount: 400_000_000, type: TransactionEntryTypeEnum.DEBIT, operatedAt: justBefore(MARCH(2)) },
                    { title: FUNDING_TITLE, amount: 600_000_000, type: TransactionEntryTypeEnum.DEBIT, operatedAt: justBefore(MARCH(2)) }
                ])
            );
            expect(yield* fetchAccountBalance(cash.id)).toBe(0);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('never funds a plain deposit account that shares the brokerage integration', () =>
        Effect.gen(function* () {
            const { dollar, brokerageService, cash } = yield* createBrokerage;
            const accountService = yield* AccountService;
            const balanceAdjustmentService = yield* BalanceAdjustmentService;
            const deposit = yield* accountService.create({
                title: 'Savings deposit',
                type: AccountTypeEnum.DEPOSIT,
                icon: UserIconNameEnum.ChartLine,
                instrumentId: dollar.id,
                currentBalance: 0,
                includeInNetWorth: true,
                isActive: true,
                externalSource: ExternalSourceEnum.MANUAL,
                integrationId: cash.integrationId
            });

            yield* balanceAdjustmentService.create(deposit.id, -100_000_000, MARCH(1), 'Correction');
            yield* brokerageService.buy(cash.integrationId ?? 0, LISTING, buyTen(100, MARCH(2)), FUNDING_TITLE);
            yield* brokerageService.reconcileFunding(FUNDING_TITLE);

            expect(yield* fetchAccountBalance(deposit.id)).toBe(-100_000_000);
            expect(yield* fetchAccountBalance(cash.id)).toBe(0);
            expect(yield* fetchBalanceAdjustments(deposit.id)).toHaveLength(1);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('funds an ordinary transfer out of brokerage cash', () =>
        Effect.gen(function* () {
            const { dollar, brokerageService, cash } = yield* createBrokerage;
            const bank = yield* seed.account({ title: 'Bank', instrumentId: dollar.id });

            yield* seed.directTransfer({
                exchangeRate: 1,
                operatedAt: MARCH(3),
                sourceAccountId: cash.id,
                sourceAmount: 50_000_000,
                sourceEntryExchangeRate: 1,
                targetAccountId: bank.id,
                targetAmount: 50_000_000,
                toIban: null
            });
            yield* brokerageService.reconcileFunding(FUNDING_TITLE);

            expect(yield* fetchBalanceAdjustments(cash.id)).toEqual([
                { title: FUNDING_TITLE, amount: 50_000_000, type: TransactionEntryTypeEnum.DEBIT, operatedAt: justBefore(MARCH(3)) }
            ]);
            expect(yield* fetchAccountBalance(cash.id)).toBe(0);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('sells the post-split units right after a split is stored, before anything applied it', () =>
        Effect.gen(function* () {
            const { securityId } = yield* buyBeforeSplit(40);

            expect(yield* fetchAccountBalance(securityId)).toBe(0);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('rejects a backdated sell before a split that leaves the holding after the split negative once reconciled', () =>
        Effect.gen(function* () {
            const { securityId } = yield* buyBeforeSplit(25);

            yield* expectBackdatedSellRejected(securityId);
            expect(yield* fetchAccountBalance(securityId)).toBe(15_000_000);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('rejects an edit that leaves the holding negative once the split is reconciled', () =>
        Effect.gen(function* () {
            const { brokerageService, securityId } = yield* buyBeforeSplit(40);
            const [buyId] = yield* findTradeIds(securityId);

            expect(
                yield* brokerageService
                    .update(buyId, { quantity: 10, price: 25, fee: 0, operatedAt: new Date('2026-02-09T12:00:00.000Z') }, FUNDING_TITLE)
                    .pipe(Effect.flip)
            ).toMatchObject({ _tag: 'InsufficientSecurityHoldingError' });
            expect(yield* fetchAccountBalance(securityId)).toBe(0);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('keeps every trade whole with its cash leg when the brokerage cash account is archived', () =>
        Effect.gen(function* () {
            const { dollar, cash, securityId, buyId, sellId } = yield* createTradedBrokerage;
            const accountArchiveService = yield* AccountArchiveService;
            const positionBefore = yield* readSecurityPosition(securityId, dollar.id);
            const securityBalanceBefore = yield* fetchAccountBalance(securityId);

            yield* accountArchiveService.archiveById(cash.id);

            for (const transactionId of [buyId, sellId]) {
                yield* expectTradeWhole(transactionId, securityId, cash.id);
            }

            expect(yield* readSecurityPosition(securityId, dollar.id)).toEqual(positionBefore);
            expect(yield* fetchAccountBalance(securityId)).toBe(securityBalanceBefore);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect.each([
        { name: 'cash then security', cashFirst: true },
        { name: 'security then cash', cashFirst: false }
    ])('archives the trades whichever of the cash and security accounts is archived first: $name', ({ cashFirst }) =>
        Effect.gen(function* () {
            const { dollar, cash, securityId, buyId, sellId } = yield* createTradedBrokerage;
            const accountArchiveService = yield* AccountArchiveService;
            const positionBefore = yield* readSecurityPosition(securityId, dollar.id);

            for (const accountId of cashFirst ? [cash.id, securityId] : [securityId, cash.id]) {
                yield* accountArchiveService.archiveById(accountId);
            }

            for (const transactionId of [buyId, sellId]) {
                expect((yield* fetchExpenseEntries(transactionId)).filter(entry => !isDefined(entry.deletedAt))).toHaveLength(0);
                expect(yield* readTrade(transactionId)).toBeNull();
            }

            yield* accountArchiveService.restoreById(securityId);

            for (const transactionId of [buyId, sellId]) {
                yield* expectTradeWhole(transactionId, securityId, cash.id);
            }

            expect(yield* readSecurityPosition(securityId, dollar.id)).toEqual(positionBefore);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('deletes an archived brokerage cash account without breaking its kept trades', () =>
        Effect.gen(function* () {
            const { cash, securityId, buyId } = yield* createTradedBrokerage;
            const accountArchiveService = yield* AccountArchiveService;
            const accountRepository = yield* AccountRepository;

            yield* accountArchiveService.archiveById(cash.id);
            yield* accountArchiveService.deleteById(cash.id);

            expect(yield* accountRepository.findByIdIncludingArchived(cash.id)).toBeUndefined();
            expect(yield* fetchAccountBalance(securityId)).toBe(6_000_000);
            expect((yield* fetchExpenseEntries(buyId)).filter(entry => entry.accountId === securityId)).toHaveLength(1);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('moves a sell onto the exact second of a backdated buy that covers it whatever their sync ids', () =>
        Effect.gen(function* () {
            const { brokerageService, cash, securityId, sellId } = yield* createTradedBrokerage;

            yield* brokerageService.buy(
                cash.integrationId ?? 0,
                LISTING,
                { quantity: 4, price: 100, fee: 0, operatedAt: MARCH(1) },
                FUNDING_TITLE
            );

            const [, , backdatedBuyId] = yield* findTradeIds(securityId);

            yield* setSyncId(sellId, 'aaaaaaaa-0000');
            yield* setSyncId(backdatedBuyId, 'zzzzzzzz-0000');
            yield* brokerageService.update(sellId, { quantity: 4, price: 125, fee: 0, operatedAt: MARCH(1) }, FUNDING_TITLE);

            expect(yield* fetchAccountBalance(securityId)).toBe(10_000_000);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('rejects moving a sell onto the second of a backdated buy that does not cover it', () =>
        Effect.gen(function* () {
            const { brokerageService, cash, securityId, sellId } = yield* createTradedBrokerage;

            yield* brokerageService.buy(
                cash.integrationId ?? 0,
                LISTING,
                { quantity: 3, price: 100, fee: 0, operatedAt: MARCH(1) },
                FUNDING_TITLE
            );
            yield* expectSellMoveRejected(brokerageService, sellId, MARCH(1));
            expect(yield* fetchAccountBalance(securityId)).toBe(9_000_000);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect.each([
        { name: 'sell sync id first', sellSyncId: 'aaaaaaaa-0000', buySyncId: 'zzzzzzzz-0000' },
        { name: 'buy sync id first', sellSyncId: 'zzzzzzzz-0000', buySyncId: 'aaaaaaaa-0000' }
    ])('counts a same-second buy before the sell whatever their sync ids in the minimum holding: $name', ({ sellSyncId, buySyncId }) =>
        Effect.gen(function* () {
            const { brokerageService, cash } = yield* createBrokerage;
            const balances = yield* AccountBalanceRepository;
            const securityId = yield* brokerageService.buy(cash.integrationId ?? 0, LISTING, buyTen(100, MARCH(2)), FUNDING_TITLE);

            yield* brokerageService.sell(securityId, { quantity: 7, price: 125, fee: 0, operatedAt: MARCH(2) }, FUNDING_TITLE);

            const [buyId, sellId] = yield* findTradeIds(securityId);

            yield* setSyncId(buyId, buySyncId);
            yield* setSyncId(sellId, sellSyncId);

            expect(yield* balances.getMinimumLedgerBalanceFrom(securityId, MARCH(2))).toBe(3_000_000);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('sells a new trade after same-second trades whose sync ids order before it', () =>
        Effect.gen(function* () {
            const { brokerageService, cash } = yield* createBrokerage;
            const integrationId = cash.integrationId ?? 0;

            const securityId = yield* brokerageService.buy(integrationId, LISTING, buyTen(100, MARCH(2)), FUNDING_TITLE);

            yield* brokerageService.sell(securityId, { quantity: 4, price: 125, fee: 0, operatedAt: MARCH(2) }, FUNDING_TITLE);
            yield* brokerageService.buy(integrationId, LISTING, buyTen(100, MARCH(2)), FUNDING_TITLE);

            const [firstBuyId, firstSellId, secondBuyId] = yield* findTradeIds(securityId);

            yield* setSyncId(firstBuyId, '00000000-0001');
            yield* setSyncId(firstSellId, '00000000-0002');
            yield* setSyncId(secondBuyId, '00000000-0003');
            yield* brokerageService.sell(securityId, { quantity: 7, price: 125, fee: 0, operatedAt: MARCH(2) }, FUNDING_TITLE);

            expect(yield* fetchAccountBalance(securityId)).toBe(9_000_000);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect.each([
        { name: 'ordered the same as the sync ids', lowestSyncIdFirst: true },
        { name: 'ordered opposite to the sync ids', lowestSyncIdFirst: false }
    ])('keeps the duplicate funding with the lowest sync id when local ids are $name', ({ lowestSyncIdFirst }) =>
        Effect.gen(function* () {
            const { brokerageService, cash } = yield* createBrokerage;
            const balanceAdjustmentService = yield* BalanceAdjustmentService;

            yield* brokerageService.buy(cash.integrationId ?? 0, LISTING, buyTen(10, MARCH(2)), FUNDING_TITLE);

            const [original] = yield* fundingIds;

            yield* balanceAdjustmentService.createFromSource(cash.id, 100_000_000, justBefore(MARCH(2)), {
                title: FUNDING_TITLE,
                externalSource: ExternalSourceEnum.BROKERAGE_FUNDING
            });

            const [firstId, secondId] = yield* fundingIds;

            expect(firstId).toBe(original);

            yield* testDb
                .update(TransactionEntityTable)
                .set({ syncId: lowestSyncIdFirst ? 'aaaaaaaa-0000' : 'zzzzzzzz-0000' })
                .where(eq(TransactionEntityTable.id, firstId));
            yield* testDb
                .update(TransactionEntityTable)
                .set({ syncId: lowestSyncIdFirst ? 'zzzzzzzz-0000' : 'aaaaaaaa-0000' })
                .where(eq(TransactionEntityTable.id, secondId));

            yield* brokerageService.reconcileFunding(FUNDING_TITLE, [cash.id]);

            expect(yield* fundingIds).toEqual([lowestSyncIdFirst ? firstId : secondId]);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect.each([
        { name: 'sorting after the sell', buySyncId: 'ffffffff-ffff-4fff-bfff-ffffffffffff' },
        { name: 'sorting before the sell', buySyncId: '00000000-0000-4000-8000-000000000000' }
    ])('sells on the day of an earlier buy whatever its sync id: $name', ({ buySyncId }) =>
        Effect.gen(function* () {
            const { brokerageService, securityId } = yield* buyTenOnMarch(2);
            const [buyId] = yield* findTradeIds(securityId);

            yield* setSyncId(buyId, buySyncId);
            yield* brokerageService.sell(securityId, { quantity: 5, price: 120, fee: 0, operatedAt: MARCH(2) }, FUNDING_TITLE);

            expect(yield* fetchAccountBalance(securityId)).toBe(5_000_000);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect.each([
        {
            name: 'sell sorting after the rebuy',
            sellSyncId: 'ffffffff-ffff-4fff-bfff-ffffffffffff',
            rebuySyncId: '00000000-0000-4000-8000-000000000001'
        },
        {
            name: 'sell sorting before the rebuy',
            sellSyncId: '00000000-0000-4000-8000-000000000001',
            rebuySyncId: 'ffffffff-ffff-4fff-bfff-ffffffffffff'
        }
    ])('funds a same-day rotation with one deposit: $name', ({ sellSyncId, rebuySyncId }) =>
        Effect.gen(function* () {
            const { brokerageService, cash, securityId } = yield* buyTenOnMarch(1);

            yield* brokerageService.sell(securityId, { quantity: 10, price: 100, fee: 0, operatedAt: MARCH(3) }, FUNDING_TITLE);
            yield* brokerageService.buy(cash.integrationId ?? 0, LISTING, buyTen(100, MARCH(3)), FUNDING_TITLE);

            const [, sellId, rebuyId] = yield* findTradeIds(securityId);

            yield* setSyncId(sellId, sellSyncId);
            yield* setSyncId(rebuyId, rebuySyncId);
            yield* brokerageService.reconcileFunding(FUNDING_TITLE, [cash.id]);

            expect(yield* fundingIds).toHaveLength(1);
            expect(yield* fetchAccountBalance(cash.id)).toBe(0);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('funds a rotation only with the opening holding when two same-second sells compete for it', () =>
        Effect.gen(function* () {
            const { brokerageService, cash, securityId } = yield* buyTenOnMarch(1);
            const sell = { quantity: 10, price: 50, fee: 0, operatedAt: MARCH(2) };

            yield* brokerageService.sell(securityId, sell, FUNDING_TITLE);
            yield* brokerageService.buy(cash.integrationId ?? 0, LISTING, buyTen(100, MARCH(2)), FUNDING_TITLE);
            yield* brokerageService.sell(securityId, sell, FUNDING_TITLE);

            expect(yield* fetchAccountBalance(cash.id)).toBe(500_000_000);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect.each([
        { name: 'its security is live', isSecurityArchived: false },
        { name: 'its security is archived', isSecurityArchived: true }
    ])(
        'counts a same-second split adjustment as holding that covers a sell before a same-second buy when $name',
        ({ isSecurityArchived }) =>
            Effect.gen(function* () {
                const { brokerageService, cash, securityId } = yield* buyTenOnMarch(1);
                const balanceAdjustmentService = yield* BalanceAdjustmentService;
                const accountArchiveService = yield* AccountArchiveService;

                yield* balanceAdjustmentService.createFromSource(securityId, 30_000_000, MARCH(2), { title: '', externalSource: null });
                yield* brokerageService.sell(securityId, { quantity: 20, price: 25, fee: 0, operatedAt: MARCH(2) }, FUNDING_TITLE);
                yield* brokerageService.buy(
                    cash.integrationId ?? 0,
                    OTHER_LISTING,
                    { quantity: 5, price: 100, fee: 0, operatedAt: MARCH(2) },
                    FUNDING_TITLE
                );

                if (isSecurityArchived) {
                    yield* accountArchiveService.archiveById(securityId);
                    yield* brokerageService.reconcileFunding(FUNDING_TITLE, [cash.id]);
                }

                expect(yield* fundingIds).toHaveLength(1);
                expect(yield* fetchAccountBalance(cash.id)).toBe(0);
            }).pipe(Effect.provide(TestLayer))
    );

    const LEG_STATES = {
        both: { archived: ['cash', 'security'], isTradeLive: false, isCashLive: false, isSecurityLive: false },
        cash: { archived: ['cash'], isTradeLive: true, isCashLive: true, isSecurityLive: true },
        security: { archived: ['security'], isTradeLive: true, isCashLive: true, isSecurityLive: false },
        none: { archived: [], isTradeLive: true, isCashLive: true, isSecurityLive: true }
    } as const;

    const readLegState = (transactionId: number, securityId: number, cashId: number) =>
        Effect.gen(function* () {
            const [transaction] = yield* testDb.select().from(TransactionEntityTable).where(eq(TransactionEntityTable.id, transactionId));
            const entries = yield* fetchExpenseEntries(transactionId);
            const isLive = (accountId: number) => entries.some(entry => entry.accountId === accountId && !isDefined(entry.deletedAt));

            return {
                isTradeLive: !isDefined(transaction.deletedAt),
                isCashLive: isLive(cashId),
                isSecurityLive: isLive(securityId)
            };
        });

    it.effect.each([
        { name: 'archive cash only', steps: [['archive', 'cash']], expected: LEG_STATES.cash },
        { name: 'archive security only', steps: [['archive', 'security']], expected: LEG_STATES.security },
        ...[
            ['cash', 'security'],
            ['security', 'cash']
        ].flatMap(([first, second]) => [
            {
                name: `${first} then ${second} archived`,
                steps: [
                    ['archive', first],
                    ['archive', second]
                ],
                expected: LEG_STATES.both
            },
            {
                name: `${first} then ${second} archived, restore cash only`,
                steps: [
                    ['archive', first],
                    ['archive', second],
                    ['restore', 'cash']
                ],
                expected: LEG_STATES.security
            },
            {
                name: `${first} then ${second} archived, restore security only`,
                steps: [
                    ['archive', first],
                    ['archive', second],
                    ['restore', 'security']
                ],
                expected: LEG_STATES.cash
            },
            {
                name: `${first} then ${second} archived, restore cash then security`,
                steps: [
                    ['archive', first],
                    ['archive', second],
                    ['restore', 'cash'],
                    ['restore', 'security']
                ],
                expected: LEG_STATES.none
            },
            {
                name: `${first} then ${second} archived, restore security then cash`,
                steps: [
                    ['archive', first],
                    ['archive', second],
                    ['restore', 'security'],
                    ['restore', 'cash']
                ],
                expected: LEG_STATES.none
            }
        ])
    ])('leaves the trade legs as if only the still archived accounts were archived: $name', ({ steps, expected }) =>
        Effect.gen(function* () {
            const { cash, securityId, buyId, sellId } = yield* createTradedBrokerage;
            const accountArchiveService = yield* AccountArchiveService;
            const cashBalanceBefore = yield* fetchAccountBalance(cash.id);

            for (const [action, account] of steps) {
                const accountId = account === 'cash' ? cash.id : securityId;

                yield* action === 'archive' ? accountArchiveService.archiveById(accountId) : accountArchiveService.restoreById(accountId);
            }

            for (const transactionId of [buyId, sellId]) {
                expect(yield* readLegState(transactionId, securityId, cash.id)).toEqual({
                    isTradeLive: expected.isTradeLive,
                    isCashLive: expected.isCashLive,
                    isSecurityLive: expected.isSecurityLive
                });
            }

            if (expected.isCashLive) {
                expect(yield* fetchAccountBalance(cash.id)).toBe(cashBalanceBefore);
            }
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect.each([
        { name: 'larger sell sync id first', largerSellSyncId: 'aaaaaaaa-0000', smallerSellSyncId: 'zzzzzzzz-0000' },
        { name: 'smaller sell sync id first', largerSellSyncId: 'zzzzzzzz-0000', smallerSellSyncId: 'aaaaaaaa-0000' }
    ])(
        'covers every same-second sell the opening holding can cover whatever their sync ids: $name',
        ({ largerSellSyncId, smallerSellSyncId }) =>
            Effect.gen(function* () {
                const { brokerageService, cash, securityId } = yield* buyTenOnMarch(1);

                yield* brokerageService.buy(cash.integrationId ?? 0, LISTING, buyTen(100, MARCH(2)), FUNDING_TITLE);
                yield* brokerageService.sell(securityId, { quantity: 12, price: 100, fee: 0, operatedAt: MARCH(2) }, FUNDING_TITLE);
                yield* brokerageService.sell(securityId, { quantity: 8, price: 100, fee: 0, operatedAt: MARCH(2) }, FUNDING_TITLE);

                const [, , largerSellId, smallerSellId] = yield* findTradeIds(securityId);

                yield* setSyncId(largerSellId, largerSellSyncId);
                yield* setSyncId(smallerSellId, smallerSellSyncId);
                yield* brokerageService.reconcileFunding(FUNDING_TITLE, [cash.id]);

                expect(yield* fetchAccountBalance(cash.id)).toBe(1_200_000_000);
            }).pipe(Effect.provide(TestLayer))
    );
    it.effect('keeps the cash and its funding when only the security of a same-second rotation is archived', () =>
        Effect.gen(function* () {
            const { brokerageService, cash } = yield* createBrokerage;
            const accountArchiveService = yield* AccountArchiveService;
            const securityId = yield* brokerageService.buy(cash.integrationId ?? 0, LISTING, buyTen(100, MARCH(2)), FUNDING_TITLE);

            yield* sellTenOnMarchTwo(brokerageService, securityId);

            const cashBalanceBefore = yield* fetchAccountBalance(cash.id);
            const fundingBefore = yield* fundingIds;

            yield* accountArchiveService.archiveById(securityId);
            yield* brokerageService.reconcileFunding(FUNDING_TITLE, [cash.id]);

            expect(yield* fetchAccountBalance(cash.id)).toBe(cashBalanceBefore);
            expect(yield* fundingIds).toEqual(fundingBefore);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('stops counting a deleted buy of an archived security as holding that covers a same-second sell', () =>
        Effect.gen(function* () {
            const { brokerageService, cash, securityId } = yield* buyTenOnMarch(1);
            const accountArchiveService = yield* AccountArchiveService;
            const transactionService = yield* TransactionService;

            yield* sellTenOnMarchTwo(brokerageService, securityId);
            yield* brokerageService.buy(cash.integrationId ?? 0, LISTING, buyTen(100, MARCH(2)), FUNDING_TITLE);

            const [openingBuyId] = yield* findTradeIds(securityId);

            yield* accountArchiveService.archiveById(securityId);
            yield* transactionService.deleteById(openingBuyId);
            expect(yield* reconciledBalance(brokerageService, cash.id)).toBe(1_000_000_000);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('keeps counting an archived buy of an archived security as holding that covers a same-second sell into another cash', () =>
        Effect.gen(function* () {
            const { dollar, brokerageService, cash, securityId } = yield* buyTenOnMarch(1);
            const accountArchiveService = yield* AccountArchiveService;
            const otherCash = yield* createOtherCash(dollar.id, cash.integrationId);

            yield* accountArchiveService.archiveById(cash.id);
            yield* sellTenOnMarchTwo(brokerageService, securityId);
            yield* brokerageService.buy(cash.integrationId ?? 0, OTHER_LISTING, buyTen(100, MARCH(2)), FUNDING_TITLE);
            yield* accountArchiveService.archiveById(securityId);
            expect(yield* reconciledBalance(brokerageService, otherCash.id)).toBe(0);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('keeps the funding of a same-second rotation when its security was archived on a device whose clock runs ahead', () =>
        Effect.gen(function* () {
            const { brokerageService, cash, securityId } = yield* buyTenOnMarch(2);

            yield* sellTenOnMarchTwo(brokerageService, securityId);
            yield* testDb.$client.unsafe("UPDATE accounts SET deleted_at = unixepoch('now') + 60 WHERE id = ?", [securityId]);
            yield* (yield* AccountArchiveService).reconcileTrades([securityId]);
            expect(yield* reconciledBalance(brokerageService, cash.id)).toBe(1_000_000_000);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('funds a backdated buy against the split adjustment it changes', () =>
        Effect.gen(function* () {
            const { brokerageService, cash, securityId } = yield* buyBeforeStoredSplit(
                { quantity: 1, price: 300, fee: 0, operatedAt: MARCH(1) },
                100,
                { eventDate: '2026-03-05', value: 3 }
            );
            const tradeOn = (quantity: number, operatedAt: Date) => ({ quantity, price: 100, fee: 0, operatedAt });

            yield* brokerageService.reconcileFunding(FUNDING_TITLE);
            yield* brokerageService.buy(cash.integrationId ?? 0, LISTING, tradeOn(2, MARCH(6)), FUNDING_TITLE);
            yield* brokerageService.sell(securityId, tradeOn(5, MARCH(6)), FUNDING_TITLE);
            yield* brokerageService.buy(cash.integrationId ?? 0, OTHER_LISTING, tradeOn(5, MARCH(6)), FUNDING_TITLE);
            yield* brokerageService.buy(
                cash.integrationId ?? 0,
                LISTING,
                { quantity: 1, price: 300, fee: 0, operatedAt: MARCH(2) },
                FUNDING_TITLE
            );

            const balanceAfterBuy = yield* fetchAccountBalance(cash.id);

            expect(balanceAfterBuy).toBe(yield* reconciledBalance(brokerageService, cash.id));
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('sells a restored security by restoring its archived brokerage cash account', () =>
        Effect.gen(function* () {
            const { brokerageService, cash, securityId } = yield* createTradedBrokerage;
            const accountArchiveService = yield* AccountArchiveService;
            const accountRepository = yield* AccountRepository;

            yield* accountArchiveService.archiveById(cash.id);
            yield* accountArchiveService.archiveById(securityId);
            yield* accountArchiveService.restoreById(securityId);
            yield* brokerageService.sell(securityId, { quantity: 6, price: 125, fee: 0, operatedAt: MARCH(6) }, FUNDING_TITLE);

            expect(yield* accountRepository.findById(cash.id)).toMatchObject({ id: cash.id, deletedAt: null });
            expect(yield* fetchAccountBalance(securityId)).toBe(0);
            expect(yield* fetchAccountBalance(cash.id)).toBe(1_250_000_000);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('buys into a brokerage by restoring its archived cash account', () =>
        Effect.gen(function* () {
            const { brokerageService, cash, securityId } = yield* buyTenOnMarch(2);
            const accountArchiveService = yield* AccountArchiveService;
            const accountRepository = yield* AccountRepository;

            yield* accountArchiveService.archiveById(cash.id);
            yield* brokerageService.buy(cash.integrationId ?? 0, LISTING, buyTen(100, MARCH(3)), FUNDING_TITLE);

            expect(yield* accountRepository.findById(cash.id)).toMatchObject({ id: cash.id, deletedAt: null });
            expect(yield* fetchAccountBalance(securityId)).toBe(20_000_000);
            expect(yield* fetchAccountBalance(cash.id)).toBe(0);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('leaves the brokerage cash account archived when the sale is rejected', () =>
        Effect.gen(function* () {
            const { cash, securityId } = yield* buyBeforeSplit(25);
            const accountRepository = yield* AccountRepository;

            yield* (yield* AccountArchiveService).archiveById(cash.id);

            yield* expectBackdatedSellRejected(securityId);
            expect((yield* accountRepository.findByIdIncludingArchived(cash.id))?.deletedAt).not.toBeNull();
            expect(yield* fetchAccountBalance(securityId)).toBe(15_000_000);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect.each([
        { name: 'cheaper buy saved first', prices: [100, 120] },
        { name: 'cheaper buy saved second', prices: [120, 100] }
    ])('takes same-second lots in sync id order whatever their local ids: $name', ({ prices }) =>
        Effect.gen(function* () {
            const { dollar, brokerageService, cash } = yield* createBrokerage;
            const integrationId = cash.integrationId ?? 0;
            const [firstPrice, secondPrice] = prices;
            const securityId = yield* brokerageService.buy(integrationId, LISTING, buyTen(firstPrice, MARCH(2)), FUNDING_TITLE);

            yield* brokerageService.buy(integrationId, LISTING, buyTen(secondPrice, MARCH(2)), FUNDING_TITLE);

            const [firstId, secondId] = yield* findTradeIds(securityId);

            yield* setCreatedAt(firstId, MARCH(2));
            yield* setCreatedAt(secondId, MARCH(2));
            yield* setSyncId(firstId, `00000000-${firstPrice}`);
            yield* setSyncId(secondId, `00000000-${secondPrice}`);
            yield* brokerageService.sell(securityId, { quantity: 5, price: 125, fee: 0, operatedAt: MARCH(2) }, FUNDING_TITLE);

            expect(yield* readSecurityPosition(securityId, dollar.id)).toMatchObject({
                amount: 15,
                costBasis: 1700,
                realizedProfitLoss: 125
            });
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('moves same-second units before selling them from the destination account whatever their sync ids', () =>
        Effect.gen(function* () {
            const { dollar, brokerageService, cash } = yield* createBrokerage;
            const otherBroker = yield* createBrokerageWithBalance(0);
            const securityId = yield* brokerageService.buy(cash.integrationId ?? 0, LISTING, buyTen(100, MARCH(2)), FUNDING_TITLE);
            const destinationId = yield* brokerageService.buy(
                otherBroker.cash.integrationId ?? 0,
                LISTING,
                buyTen(100, MARCH(1)),
                FUNDING_TITLE
            );

            yield* turnIntoTransfer((yield* findTradeIds(destinationId))[0], securityId, destinationId);
            yield* brokerageService.sell(destinationId, { quantity: 10, price: 125, fee: 0, operatedAt: MARCH(2) }, FUNDING_TITLE);

            const [transferId, sellId] = yield* findTradeIds(destinationId);

            yield* setSyncId(transferId, 'zzzzzzzz-0000');
            yield* setSyncId(sellId, 'aaaaaaaa-0000');

            expect(yield* readSecurityPosition(destinationId, dollar.id)).toMatchObject({
                amount: 0,
                realizedProfitLoss: 250
            });
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('moves same-second units through a chain of accounts in the order the transfers were entered', () =>
        Effect.gen(function* () {
            const { dollar, brokerageService, cash } = yield* createBrokerage;
            const middleBroker = yield* createBrokerageWithBalance(0);
            const lastBroker = yield* createBrokerageWithBalance(0);
            const firstId = yield* brokerageService.buy(cash.integrationId ?? 0, LISTING, buyTen(100, MARCH(2)), FUNDING_TITLE);
            const [middleId, lastId] = yield* Effect.forEach([middleBroker, lastBroker], broker =>
                brokerageService.buy(broker.cash.integrationId ?? 0, LISTING, buyTen(100, MARCH(1)), FUNDING_TITLE)
            );
            const [firstTransferId] = yield* findTradeIds(middleId);
            const [secondTransferId] = yield* findTradeIds(lastId);

            yield* turnIntoTransfer(firstTransferId, firstId, middleId);
            yield* turnIntoTransfer(secondTransferId, middleId, lastId);
            yield* setCreatedAt(firstTransferId, MARCH(3));
            yield* setCreatedAt(secondTransferId, MARCH(4));
            yield* setSyncId(firstTransferId, 'zzzzzzzz-0000');
            yield* setSyncId(secondTransferId, 'aaaaaaaa-0000');
            yield* brokerageService.sell(lastId, { quantity: 10, price: 125, fee: 0, operatedAt: MARCH(2) }, FUNDING_TITLE);

            expect(yield* readSecurityPosition(lastId, dollar.id)).toMatchObject({ amount: 0, realizedProfitLoss: 250 });
        }).pipe(Effect.provide(TestLayer))
    );
});
