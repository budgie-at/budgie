import { BalanceQueryService } from '@app/finance-query/service/balance-query.service';
import { RUNWAY_MINIMUM_MONTHS } from '@app/runway/constant/runway-minimum-months.constant';
import {
    AccountBalanceRepository,
    AccountDebtTypeEnum,
    AccountTypeEnum,
    HOUSEHOLD_SYNC_ZONE,
    InstrumentTypeEnum,
    convertToMicroUnits
} from '@budgie/contracts';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import {
    earn,
    juneAt,
    seed,
    seedBitcoinCryptoAccount,
    seedEuroHryvniaAccounts,
    seedEuroHryvniaAccountsWithHidden,
    seedExchangeRate,
    seedLedgerBalance,
    seedRunwayHistory,
    testDb,
    TestLayer
} from '../../harness';

const BITCOIN_EURO_RATE = 50_000;

describe('BalanceQueryService', () => {
    it.effect('returns active and inactive accounts with converted balances and net worth flags', () =>
        Effect.gen(function* () {
            const balanceQueryService = yield* BalanceQueryService;
            const { euro } = yield* seedEuroHryvniaAccountsWithHidden();

            const accounts = yield* balanceQueryService.accounts(euro.id);
            const byTitle = new Map(accounts.map(account => [account.title, account]));

            expect(byTitle.get('Main card')).toMatchObject({
                isActive: true,
                includeInNetWorth: true,
                isValued: true,
                balance: convertToMicroUnits(100),
                convertedBalance: convertToMicroUnits(100),
                debtOutstanding: null
            });
            expect(byTitle.get('Hryvnia wallet')).toMatchObject({
                isValued: true,
                balance: convertToMicroUnits(1000),
                convertedBalance: convertToMicroUnits(20),
                instrument: { code: 'UAH' }
            });
            expect(byTitle.get('Hidden')).toMatchObject({ isActive: false, includeInNetWorth: false });
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('distinguishes a missing fiat rate from the Home display fallback', () =>
        Effect.gen(function* () {
            const balanceQueryService = yield* BalanceQueryService;
            const balances = yield* AccountBalanceRepository;
            const { euro } = yield* seedEuroHryvniaAccounts();
            const foreign = yield* seed.instrument({ code: 'XFX', name: 'Unquoted currency', type: InstrumentTypeEnum.FIAT });
            const wallet = yield* seed.account({ instrumentId: foreign.id, type: AccountTypeEnum.BANK });
            const amount = convertToMicroUnits(95);

            yield* seedLedgerBalance(wallet.id, amount);

            const home = yield* balances.getHomeAccountRows(euro.id);
            const accounts = yield* balanceQueryService.accounts(euro.id);

            expect(home.find(row => row.account.id === wallet.id)).toMatchObject({
                hasRate: false,
                isValued: true,
                convertedBalance: amount
            });
            expect(accounts.find(account => account.id === wallet.id)).toMatchObject({ isValued: false, balance: amount });
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('reports a crypto account without an exchange rate as not valued instead of zero worth', () =>
        Effect.gen(function* () {
            const balanceQueryService = yield* BalanceQueryService;
            const { account, euro } = yield* seedBitcoinCryptoAccount(convertToMicroUnits(2));

            const [row] = yield* balanceQueryService.accounts(euro.id);

            expect(row).toMatchObject({ id: account.id, isValued: false, convertedBalance: 0, balance: convertToMicroUnits(2) });
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('reports debt accounts with their outstanding amount', () =>
        Effect.gen(function* () {
            const balanceQueryService = yield* BalanceQueryService;
            const { euro, euroAccount } = yield* seedEuroHryvniaAccounts();
            const debtAccount = yield* seed.account({
                title: 'Loan',
                type: AccountTypeEnum.DEBT,
                debtType: AccountDebtTypeEnum.BORROW,
                instrumentId: euro.id
            });
            const opening = yield* earn(euroAccount.id, 300, 'Loan payout', juneAt(3));

            yield* seed.debtEvent(opening.id, debtAccount.id, convertToMicroUnits(300));

            const accounts = yield* balanceQueryService.accounts(euro.id);
            const loan = accounts.find(account => account.id === debtAccount.id);

            expect(loan?.type).toBe(AccountTypeEnum.DEBT);
            expect(loan?.debtType).toBe(AccountDebtTypeEnum.BORROW);
            expect(loan?.debtOutstanding).toEqual({ amount: convertToMicroUnits(300), convertedAmount: convertToMicroUnits(300) });
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('marks an account shared by another household member', () =>
        Effect.gen(function* () {
            const balanceQueryService = yield* BalanceQueryService;
            const { euro } = yield* seedEuroHryvniaAccounts();
            const sharedAccount = yield* seed.account({ title: 'Partner card', instrumentId: euro.id });

            yield* testDb.$client.unsafe('UPDATE accounts SET sync_zone = ? WHERE id = ?', [HOUSEHOLD_SYNC_ZONE, sharedAccount.id]);
            yield* testDb.$client.unsafe('DELETE FROM sync_outbox WHERE sync_id = (SELECT sync_id FROM accounts WHERE id = ?)', [
                sharedAccount.id
            ]);

            const accounts = yield* balanceQueryService.accounts(euro.id);

            expect(accounts.find(account => account.id === sharedAccount.id)?.isSharedByOther).toBe(true);
            expect(accounts.find(account => account.title === 'Main card')?.isSharedByOther).toBe(false);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('sums net worth over owned net-worth accounts only and is zero without accounts', () =>
        Effect.gen(function* () {
            const balanceQueryService = yield* BalanceQueryService;
            const { euro, euroAccount, hryvniaAccount } = yield* seedEuroHryvniaAccounts();

            expect(yield* balanceQueryService.netWorth(euro.id)).toBe(0);

            const excluded = yield* seed.account({ title: 'Excluded', instrumentId: euro.id, includeInNetWorth: false });

            yield* seedLedgerBalance(euroAccount.id, convertToMicroUnits(100));
            yield* seedLedgerBalance(hryvniaAccount.id, convertToMicroUnits(1000));
            yield* seedLedgerBalance(excluded.id, convertToMicroUnits(777));

            expect(yield* balanceQueryService.netWorth(euro.id)).toBe(convertToMicroUnits(120));
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('has no runway history on an empty database', () =>
        Effect.gen(function* () {
            const balanceQueryService = yield* BalanceQueryService;
            const { euro } = yield* seedEuroHryvniaAccounts();

            const runway = yield* balanceQueryService.runway(euro.id, false);

            expect(runway.hasEnoughHistory).toBe(false);
            expect(runway.computation.monthsUsed).toBeLessThan(RUNWAY_MINIMUM_MONTHS);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('computes a positive runway from several months of income above spending', () =>
        Effect.gen(function* () {
            const balanceQueryService = yield* BalanceQueryService;
            const { euro, euroAccount } = yield* seedEuroHryvniaAccounts();

            yield* seedRunwayHistory(euroAccount.id);

            const runway = yield* balanceQueryService.runway(euro.id, false);

            expect(runway.hasEnoughHistory).toBe(true);
            expect(runway.computation.isPositive).toBe(true);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('adds a valued crypto account to the liquid total only when crypto is included', () =>
        Effect.gen(function* () {
            const balanceQueryService = yield* BalanceQueryService;
            const { euro, euroAccount } = yield* seedEuroHryvniaAccounts();

            yield* seedLedgerBalance(euroAccount.id, convertToMicroUnits(1000));

            const { bitcoin } = yield* seedBitcoinCryptoAccount(convertToMicroUnits(2));

            yield* seedExchangeRate(bitcoin.id, euro.id, BITCOIN_EURO_RATE);

            const withoutCrypto = yield* balanceQueryService.runway(euro.id, false);
            const withCrypto = yield* balanceQueryService.runway(euro.id, true);

            expect(withoutCrypto.computation.liquid).toBe(convertToMicroUnits(1000));
            expect(withCrypto.computation.liquid).toBe(convertToMicroUnits(1000 + 2 * BITCOIN_EURO_RATE));
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('adds nothing for an unvalued crypto account even when crypto is included', () =>
        Effect.gen(function* () {
            const balanceQueryService = yield* BalanceQueryService;
            const { euro, euroAccount } = yield* seedEuroHryvniaAccounts();

            yield* seedLedgerBalance(euroAccount.id, convertToMicroUnits(1000));
            yield* seedBitcoinCryptoAccount(convertToMicroUnits(2));

            const withCrypto = yield* balanceQueryService.runway(euro.id, true);

            expect(withCrypto.computation.liquid).toBe(convertToMicroUnits(1000));
        }).pipe(Effect.provide(TestLayer))
    );
});
