import { AccountTypeEnum, convertToMicroUnits } from '@budgie/contracts';
import { SavingsPlanTool } from '@budgie/finance-chat';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import {
    FINANCE_NOW,
    financeToolTestLayer,
    freezeDateClock,
    seed,
    seedBitcoinCryptoAccount,
    seedEuroHryvniaAccounts,
    seedLedgerBalance,
    toFieldRecord
} from '../../harness';

const toolLayer = financeToolTestLayer(SavingsPlanTool.layer);

const seedSavings = Effect.gen(function* () {
    const { euro } = yield* seedEuroHryvniaAccounts();
    const savings = yield* seed.account({
        title: 'Savings',
        type: AccountTypeEnum.SAVINGS,
        instrumentId: euro.id,
        includeInNetWorth: false
    });

    yield* seedLedgerBalance(savings.id, convertToMicroUnits(6500));
});

describe('SAVINGS_PLAN tool', () => {
    freezeDateClock(FINANCE_NOW);

    it.effect('withholds savings progress if an active deposit outside net worth has no conversion rate', () =>
        Effect.gen(function* () {
            const tool = yield* SavingsPlanTool;
            const { bitcoin } = yield* seedBitcoinCryptoAccount();
            const deposit = yield* seed.account({ type: AccountTypeEnum.DEPOSIT, instrumentId: bitcoin.id, includeInNetWorth: false });

            yield* seedLedgerBalance(deposit.id, convertToMicroUnits(1));

            const result = yield* tool.run({ target: 500, months: 3 });

            expect(result.note).toBe('CANNOT_CALCULATE_WITH_MISSING_EXCHANGE_RATES');
            expect(result.summary).toEqual([]);
        }).pipe(Effect.provide(toolLayer))
    );

    it.effect('says when the target is reached at a monthly amount', () =>
        Effect.gen(function* () {
            const tool = yield* SavingsPlanTool;
            yield* seedSavings;

            const result = yield* tool.run({ target: 10_000, monthly: 300 });

            expect(toFieldRecord(result.summary)).toEqual({
                target: '€10,000.00',
                saved_now: '€6,500.00',
                missing: '€3,500.00',
                saved_per_month: '€300.00',
                months_needed: '12',
                reached_in: '2027-06'
            });
        }).pipe(Effect.provide(toolLayer))
    );

    it.effect('says how much to save each month for a deadline', () =>
        Effect.gen(function* () {
            const tool = yield* SavingsPlanTool;
            yield* seedSavings;

            const result = yield* tool.run({ target: 10_000, months: 7 });

            expect(toFieldRecord(result.summary)).toEqual({
                target: '€10,000.00',
                saved_now: '€6,500.00',
                missing: '€3,500.00',
                deadline_months: '7',
                required_per_month: '€500.00'
            });
            expect(result.note).toBeNull();
        }).pipe(Effect.provide(toolLayer))
    );

    it.effect('rounds required deposits up to cents and checks an explicit contribution against the deadline', () =>
        Effect.gen(function* () {
            const tool = yield* SavingsPlanTool;
            yield* seedSavings;

            const result = yield* tool.run({ target: 6600, months: 3, monthly: 33.33 });
            const enough = yield* tool.run({ target: 6600, months: 3, monthly: 33.34 });

            expect(toFieldRecord(enough.summary)).toMatchObject({ meets_deadline: 'yes', months_needed: '3' });
            expect(toFieldRecord(result.summary)).toMatchObject({
                saved_per_month: '€33.33',
                required_per_month: '€33.34',
                meets_deadline: 'no',
                months_needed: '4'
            });
        }).pipe(Effect.provide(toolLayer))
    );

    it.effect('rejects fractional and invalid deadlines and amounts that cannot be represented', () =>
        Effect.gen(function* () {
            const tool = yield* SavingsPlanTool;
            const invalid = [{ months: 0 }, { months: 1.5 }, { months: 1201 }, { monthly: 0.001 }, { monthly: Number.MAX_VALUE }];

            const failures = yield* Effect.forEach(invalid, input => Effect.flip(tool.run({ target: 200, ...input })));

            expect(failures.every(error => error._tag === 'SchemaError')).toBe(true);
        }).pipe(Effect.provide(toolLayer))
    );

    it.effect('gives no date when the target is reached or nothing is known to be left over', () =>
        Effect.gen(function* () {
            const tool = yield* SavingsPlanTool;
            yield* seedSavings;

            const reached = yield* tool.run({ target: 5000 });
            const unknown = yield* tool.run({ target: 10_000 });

            expect(toFieldRecord(reached.summary)).toMatchObject({ missing: 'nothing, the target is already reached' });
            expect(reached.note).toBeNull();
            expect(toFieldRecord(unknown.summary)).not.toHaveProperty('reached_in');
            expect(unknown.note).toBe('INSUFFICIENT_HISTORY_FOR_RUNWAY');
        }).pipe(Effect.provide(toolLayer))
    );
});
