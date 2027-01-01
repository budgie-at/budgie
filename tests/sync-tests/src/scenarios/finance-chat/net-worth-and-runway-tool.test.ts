import { convertToMicroUnits } from '@budgie/contracts';
import { NetWorthAndRunwayTool } from '@budgie/finance-chat';
import { describe, expect, it } from '@effect/vitest';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';

import {
    earn,
    financeToolTestLayer,
    seedEuroHryvniaAccounts,
    seedLedgerBalance,
    seedRunwayHistory,
    spend,
    toFieldRecord
} from '../../harness';

const toolLayer = financeToolTestLayer(NetWorthAndRunwayTool.layer);

describe('NET_WORTH_AND_RUNWAY tool', () => {
    it.effect('reports net worth and says the runway needs more history on an empty database', () =>
        Effect.gen(function* () {
            const tool = yield* NetWorthAndRunwayTool;
            const { euroAccount } = yield* seedEuroHryvniaAccounts();

            yield* seedLedgerBalance(euroAccount.id, convertToMicroUnits(100));

            const result = yield* tool.run({});

            expect(toFieldRecord(result.summary)).toEqual({
                net_worth: '€100.00',
                in_crypto: '€0.00',
                in_stocks: '€0.00',
                in_savings: '€0.00',
                in_bank_and_cash: '€100.00',
                liquid: '€100.00',
                runway_months: 'unknown, there is not enough history yet to calculate it'
            });
            expect(result.note).toBe('INSUFFICIENT_HISTORY_FOR_RUNWAY');
        }).pipe(Effect.provide(toolLayer))
    );

    it.effect('says the money does not run out when income is above spending', () =>
        Effect.gen(function* () {
            const tool = yield* NetWorthAndRunwayTool;
            const { euroAccount } = yield* seedEuroHryvniaAccounts();

            yield* seedRunwayHistory(euroAccount.id);
            yield* seedLedgerBalance(euroAccount.id, convertToMicroUnits(5000));

            const result = yield* tool.run({});
            const summary = toFieldRecord(result.summary);

            expect(Object.keys(summary)).toEqual(
                expect.arrayContaining(['net_worth', 'liquid', 'monthly_spending', 'monthly_income', 'monthly_net'])
            );
            expect(summary).not.toHaveProperty('runway_months');
            expect(result.note).toBe('INCOME_COVERS_SPENDING_INFINITE_RUNWAY');
        }).pipe(Effect.provide(toolLayer))
    );

    it.effect('estimates the runway in months when spending is above income', () =>
        Effect.gen(function* () {
            const tool = yield* NetWorthAndRunwayTool;
            const { euroAccount } = yield* seedEuroHryvniaAccounts();
            const now = yield* DateTime.nowAsDate;

            yield* Effect.forEach(
                [1, 2, 3, 4],
                monthsAgo =>
                    Effect.all([
                        earn(euroAccount.id, 1000, 'ACME SALARY', new Date(now.getFullYear(), now.getMonth() - monthsAgo, 10, 12)),
                        spend(euroAccount.id, 3000, 'Rent', new Date(now.getFullYear(), now.getMonth() - monthsAgo, 12, 12))
                    ]),
                { discard: true }
            );
            yield* seedLedgerBalance(euroAccount.id, convertToMicroUnits(9000));

            const result = yield* tool.run({});

            expect(toFieldRecord(result.summary)['runway_months']).toMatch(/^\d+(\.\d)?$/u);
            expect(result.note).toBeNull();

            yield* seedLedgerBalance(euroAccount.id, convertToMicroUnits(900_000));

            const lasting = yield* tool.run({});

            expect(toFieldRecord(lasting.summary)).not.toHaveProperty('runway_months');
            expect(lasting.note).toBe('SPENDING_SLIGHTLY_ABOVE_INCOME_MONEY_LASTS_OVER_5_YEARS');
        }).pipe(Effect.provide(toolLayer))
    );
});
