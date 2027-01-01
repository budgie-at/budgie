import { AccountTypeEnum, SettingsEntityTable, convertToMicroUnits } from '@budgie/contracts';
import { AccountBalancesTool } from '@budgie/finance-chat';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import {
    financeToolTestLayer,
    seed,
    seedBitcoinCryptoAccount,
    seedEuroHryvniaAccounts,
    seedEuroHryvniaAccountsWithHidden,
    seedExchangeRate,
    seedLedgerBalance,
    testDb,
    toFieldRecord
} from '../../harness';

const toolLayer = financeToolTestLayer(AccountBalancesTool.layer);

describe('ACCOUNT_BALANCES tool', () => {
    it.effect('lists active accounts first with the base amount for foreign currencies and flags the rest', () =>
        Effect.gen(function* () {
            const tool = yield* AccountBalancesTool;
            const { hryvnia } = yield* seedEuroHryvniaAccountsWithHidden();

            const result = yield* tool.run({});

            expect(toFieldRecord(result.summary)).toEqual({
                net_worth: '€120.00',
                account_scope: 'active owned accounts, regardless of net worth settings',
                in_crypto: '€0.00',
                in_stocks: '€0.00',
                in_savings: '€0.00',
                in_bank_and_cash: '€120.00',
                accounts: '3'
            });
            expect(result.rows.map(toFieldRecord)).toEqual([
                { name: 'Main card', balance: '€100.00' },
                { name: 'Hryvnia wallet', balance: `${hryvnia.symbol}1,000.00`, inBase: '€20.00' },
                { name: 'Hidden', balance: '€5.00', flags: 'inactive, not in net worth' }
            ]);
            expect(result.resolvedPeriod).toBeNull();
        }).pipe(Effect.provide(toolLayer))
    );

    it.effect('shows active crypto, stocks, savings, bank and cash alongside net worth', () =>
        Effect.gen(function* () {
            const tool = yield* AccountBalancesTool;
            const { euroAccount, euro } = yield* seedEuroHryvniaAccounts();
            const { bitcoin } = yield* seedBitcoinCryptoAccount(convertToMicroUnits(0.02));
            const stocks = yield* seed.account({ title: 'Broker', type: AccountTypeEnum.STOCKS, instrumentId: euro.id });
            const deposit = yield* seed.account({ title: 'Deposit', type: AccountTypeEnum.DEPOSIT, instrumentId: euro.id });

            yield* seedExchangeRate(bitcoin.id, euro.id, 60_000);
            yield* seedLedgerBalance(euroAccount.id, convertToMicroUnits(100));
            yield* seedLedgerBalance(stocks.id, convertToMicroUnits(700));
            yield* seedLedgerBalance(deposit.id, convertToMicroUnits(50));

            const result = yield* tool.run({});

            expect(toFieldRecord(result.summary)).toEqual({
                net_worth: '€2,050.00',
                account_scope: 'active owned accounts, regardless of net worth settings',
                in_crypto: '€1,200.00',
                in_stocks: '€700.00',
                in_savings: '€50.00',
                in_bank_and_cash: '€100.00',
                accounts: '5'
            });
        }).pipe(Effect.provide(toolLayer))
    );

    it.effect('says when crypto without a known price is left out instead of reporting no crypto', () =>
        Effect.gen(function* () {
            const tool = yield* AccountBalancesTool;
            const { account } = yield* seedBitcoinCryptoAccount();

            yield* seedLedgerBalance(account.id, convertToMicroUnits(0.02));

            const result = yield* tool.run({});

            expect(toFieldRecord(result.summary)).not.toHaveProperty('in_crypto');
            expect(toFieldRecord(result.summary)).not.toHaveProperty('net_worth');
            expect(toFieldRecord(result.rows[0])).toMatchObject({ flags: 'not valued in the base currency' });
        }).pipe(Effect.provide(toolLayer))
    );

    it.effect('keeps native balances but withholds affected totals when a fiat exchange rate is missing', () =>
        Effect.gen(function* () {
            const tool = yield* AccountBalancesTool;
            const foreign = yield* seed.instrument({ code: 'XTS', name: 'Test currency', symbol: 'X' });
            const wallet = yield* seed.account({ title: 'Unknown rate', type: AccountTypeEnum.CASH, instrumentId: foreign.id });

            yield* seedLedgerBalance(wallet.id, convertToMicroUnits(300));

            const result = yield* tool.run({});

            expect(toFieldRecord(result.summary)).not.toHaveProperty('net_worth');
            expect(toFieldRecord(result.summary)).not.toHaveProperty('in_bank_and_cash');
            expect(toFieldRecord(result.summary)).toHaveProperty('in_savings', '$0.00');
            expect(result.rows.map(toFieldRecord)).toEqual([
                { name: 'Unknown rate', balance: 'X300.00', flags: 'not valued in the base currency' }
            ]);
        }).pipe(Effect.provide(toolLayer))
    );

    it.effect('shows a crypto balance as a quantity with its symbol suffix instead of rounding to cents', () =>
        Effect.gen(function* () {
            const tool = yield* AccountBalancesTool;
            const { account } = yield* seedBitcoinCryptoAccount();

            yield* seedLedgerBalance(account.id, convertToMicroUnits(0.0049));

            const result = yield* tool.run({});

            expect(result.rows.map(toFieldRecord)).toEqual([expect.objectContaining({ balance: '0.0049 BTC' })]);
        }).pipe(Effect.provide(toolLayer))
    );

    it.effect('keeps cents for a sub-unit amount even when cents are hidden in the settings', () =>
        Effect.gen(function* () {
            const tool = yield* AccountBalancesTool;
            const account = yield* seed.account({ title: 'Pocket' });

            yield* testDb.update(SettingsEntityTable).set({ showCents: false });
            yield* seedLedgerBalance(account.id, convertToMicroUnits(0.49));

            const result = yield* tool.run({});

            expect(result.rows.map(toFieldRecord)).toEqual([expect.objectContaining({ balance: '$0.49' })]);
        }).pipe(Effect.provide(toolLayer))
    );

    it.effect('says so when there are no accounts', () =>
        Effect.gen(function* () {
            const tool = yield* AccountBalancesTool;

            const result = yield* tool.run({});

            expect(result.rows).toEqual([]);
            expect(result.note).toBe('NO_ACCOUNTS_FOUND');
        }).pipe(Effect.provide(toolLayer))
    );
});
