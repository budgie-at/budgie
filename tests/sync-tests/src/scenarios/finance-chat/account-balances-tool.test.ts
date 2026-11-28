import { AccountBalancesTool } from '@app/finance-chat/tool/account-balances-tool.service';
import { AccountTypeEnum, convertToMicroUnits } from '@budgie/contracts';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import { financeToolTestLayer, seed, seedEuroHryvniaAccounts, seedLedgerBalance, toFieldRecord } from '../../harness';

const toolLayer = financeToolTestLayer(AccountBalancesTool.layer);

describe('ACCOUNT_BALANCES tool', () => {
    it.effect('lists active accounts first with the base amount for foreign currencies and flags the rest', () =>
        Effect.gen(function* () {
            const tool = yield* AccountBalancesTool;
            const { euro, euroAccount, hryvnia, hryvniaAccount } = yield* seedEuroHryvniaAccounts();
            const hiddenAccount = yield* seed.account({
                title: 'Hidden',
                type: AccountTypeEnum.CASH,
                instrumentId: euro.id,
                isActive: false,
                includeInNetWorth: false
            });

            yield* seedLedgerBalance(euroAccount.id, convertToMicroUnits(100));
            yield* seedLedgerBalance(hryvniaAccount.id, convertToMicroUnits(1000));
            yield* seedLedgerBalance(hiddenAccount.id, convertToMicroUnits(5));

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

    it.effect('says so when there are no accounts', () =>
        Effect.gen(function* () {
            const tool = yield* AccountBalancesTool;

            const result = yield* tool.run({});

            expect(result.rows).toEqual([]);
            expect(result.note).toContain('no accounts');
        }).pipe(Effect.provide(toolLayer))
    );
});
