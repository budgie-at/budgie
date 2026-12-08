import {
    AccountBalanceRepository,
    AccountDebtTypeEnum,
    AccountTypeEnum,
    CurrencyEnum,
    DebtEventDirectionEnum,
    DebtEventEntityTable,
    DebtEventSourceEnum,
    ExchangeRateEntityTable,
    InstrumentTypeEnum,
    PRECISION,
    SettingsEntityTable,
    convertFromMicroUnits
} from '@budgie/contracts';
import { AccountBalanceIncrementalService } from '@budgie/ledger';
import { WealthSeriesService } from '@budgie/market';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { requireInstrument, seed, testDb, TestLayer } from '../../harness';

const seedHomeMix = Effect.gen(function* () {
    const balances = yield* AccountBalanceRepository;
    const euro = yield* requireInstrument(CurrencyEnum.EUR);
    const coin = yield* seed.instrument({ code: 'XNW', name: 'Net worth coin', type: InstrumentTypeEnum.CRYPTO });
    const cash = yield* seed.account({ title: 'cash', instrumentId: euro.id, type: AccountTypeEnum.CASH });
    const wallet = yield* seed.account({ title: 'wallet', instrumentId: coin.id, type: AccountTypeEnum.CRYPTO_SYNC });
    const loan = yield* seed.account({
        title: 'loan',
        instrumentId: euro.id,
        type: AccountTypeEnum.DEBT,
        debtType: AccountDebtTypeEnum.BORROW,
        targetBalance: 300 * PRECISION
    });

    yield* testDb.update(SettingsEntityTable).set({ defaultInstrumentId: euro.id });
    yield* testDb
        .insert(ExchangeRateEntityTable)
        .values({ source: 'test', baseInstrumentId: coin.id, quoteInstrumentId: euro.id, rate: 50_000 });
    yield* seed.bankPairIncome(
        { externalId: 'cash-salary', operatedAt: new Date('2026-06-02T12:00:00.000Z') },
        { accountId: cash.id, amount: 900 * PRECISION }
    );
    yield* seed.bankPairIncome(
        { externalId: 'cash-bonus', operatedAt: new Date('2026-07-15T12:00:00.000Z') },
        { accountId: cash.id, amount: 600 * PRECISION }
    );
    yield* seed.bankPairIncome(
        { externalId: 'wallet-deposit', operatedAt: new Date('2026-06-20T12:00:00.000Z') },
        { accountId: wallet.id, amount: PRECISION }
    );
    yield* balances.upsert({ accountId: wallet.id, amount: 2 * PRECISION });
    yield* testDb.insert(DebtEventEntityTable).values({
        debtAccountId: loan.id,
        direction: DebtEventDirectionEnum.OPEN,
        source: DebtEventSourceEnum.MANUAL,
        amount: 300 * PRECISION,
        operatedAt: new Date('2026-06-10T12:00:00.000Z')
    });
    yield* (yield* AccountBalanceIncrementalService).updateBalancesByAccountIds([cash.id, loan.id]);

    return { euro, loan, wallet };
});

describe('market-data/net-worth-series-home-total', () => {
    it.effect('ends the net worth series at the Home header total with a crypto sync wallet and a debt', () =>
        Effect.gen(function* () {
            const balances = yield* AccountBalanceRepository;
            const { euro, loan, wallet } = yield* seedHomeMix;
            const homeRows = yield* balances.getHomeAccountRows(euro.id);
            const homeTotal = homeRows
                .filter(row => row.account.includeInNetWorth && row.isSharedByOther === 0)
                .reduce((total, row) => total + convertFromMicroUnits(row.convertedBalance), 0);
            const series = yield* Effect.flatMap(WealthSeriesService, service => service.loadNetWorth(euro.id));
            const lastPoint = series.at(-1);

            expect(homeRows.find(row => row.account.id === wallet.id)?.convertedBalance).toBe(100_000 * PRECISION);
            expect(homeRows.find(row => row.account.id === loan.id)?.convertedBalance).toBeLessThan(0);
            expect(series.at(0)?.day).toBe('2026-06-02');
            expect(lastPoint?.value).toBe(homeTotal);
            expect(lastPoint?.liabilities).toBeLessThan(0);
            expect((lastPoint?.assets ?? 0) + (lastPoint?.liabilities ?? 0)).toBe(lastPoint?.value);
        }).pipe(Effect.provide(WealthSeriesService.layer.pipe(Layer.provideMerge(TestLayer))))
    );
});
