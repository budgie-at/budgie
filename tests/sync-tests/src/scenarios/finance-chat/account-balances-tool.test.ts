import { SettingsEntityTable, convertToMicroUnits } from '@budgie/contracts';
import { AccountBalancesTool } from '@budgie/finance-chat';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import {
    financeToolTestLayer,
    seed,
    seedBitcoinCryptoAccount,
    seedEuroHryvniaAccountsWithHidden,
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

            expect(toFieldRecord(result.summary)).toEqual({ net_worth: '€120.00', accounts: '3' });
            expect(result.rows.map(toFieldRecord)).toEqual([
                { name: 'Main card', balance: '€100.00' },
                { name: 'Hryvnia wallet', balance: `${hryvnia.symbol}1,000.00`, inBase: '€20.00' },
                { name: 'Hidden', balance: '€5.00', flags: 'inactive, not in net worth' }
            ]);
            expect(result.resolvedPeriod).toBeNull();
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
