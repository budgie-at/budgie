import { NetWorthAndRunwayTool } from '@app/finance-chat/tool/net-worth-and-runway-tool.service';
import { convertToMicroUnits } from '@budgie/contracts';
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

            expect(toFieldRecord(result.summary)).toEqual({ net_worth: '€100.00', liquid: '€100.00' });
            expect(result.note).toContain('not enough history');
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
            expect(result.note).toContain('Income covers spending');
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
        }).pipe(Effect.provide(toolLayer))
    );
});
