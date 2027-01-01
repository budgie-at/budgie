import {
    AccountTypeEnum,
    InstrumentTypeEnum,
    RecurringCadenceUnitEnum,
    RecurringSeriesKindEnum,
    convertToMicroUnits
} from '@budgie/contracts';
import { RecurringChargesTool } from '@budgie/finance-chat';
import { ExchangeRateRepository } from '@budgie/market';
import { RecurringService } from '@budgie/recurring';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import {
    FINANCE_NOW,
    financeToolTestLayer,
    freezeDateClock,
    seed,
    seedEuroHryvniaAccounts,
    seedFinanceSnapshotFixture,
    spend,
    toFieldRecord
} from '../../harness';

const toolLayer = financeToolTestLayer(RecurringChargesTool.layer);

describe('RECURRING_CHARGES tool', () => {
    freezeDateClock(FINANCE_NOW);

    it.effect('lists active recurring expenses with their monthly total and next date', () =>
        Effect.gen(function* () {
            const tool = yield* RecurringChargesTool;
            yield* seedFinanceSnapshotFixture();

            const result = yield* tool.run({});

            expect(toFieldRecord(result.summary)).toEqual({
                monthly_total: '€12.00',
                due_count_next_14_days: '1',
                due_total: '€12.00',
                due: '2026-06-18',
                name: 'NETFLIX'
            });
            expect(result.rows.map(toFieldRecord)).toEqual([{ name: 'NETFLIX', per_month: '€12.00' }]);
            expect(result.resolvedPeriod).toBeNull();
        }).pipe(Effect.provide(toolLayer))
    );

    it.effect('shows actual bills in due order and excludes payments outside the next fortnight', () =>
        Effect.gen(function* () {
            const tool = yield* RecurringChargesTool;
            const recurringService = yield* RecurringService;
            const { euro, euroAccount, transport } = yield* seedFinanceSnapshotFixture();

            yield* Effect.forEach([16, 29], day =>
                recurringService.createManual({
                    kind: RecurringSeriesKindEnum.EXPENSE,
                    title: `Annual bill ${day}`,
                    amount: convertToMicroUnits(120),
                    instrumentId: euro.id,
                    cadenceUnit: RecurringCadenceUnitEnum.YEAR,
                    cadenceInterval: 1,
                    anchorDate: new Date(2025, 5, day),
                    categoryId: transport.id,
                    accountId: euroAccount.id
                })
            );

            const result = yield* tool.run({});

            expect(toFieldRecord(result.summary)).toMatchObject({ due_count_next_14_days: '2', due_total: '€132.00' });
            expect(result.summary.filter(field => field.key === 'due' || field.key === 'name')).toEqual([
                { key: 'due', value: '2026-06-16' },
                { key: 'name', value: 'Annual bill 16' }
            ]);
            expect(result.visual).toMatchObject({
                rows: [
                    { title: 'Annual bill 16', dueDate: new Date(2026, 5, 16), amount: convertToMicroUnits(120) },
                    { title: 'NETFLIX', dueDate: new Date(2026, 5, 18), amount: convertToMicroUnits(12) }
                ]
            });
        }).pipe(Effect.provide(toolLayer))
    );

    it.effect('withholds a detected foreign bill until its currency can be converted', () =>
        Effect.gen(function* () {
            const tool = yield* RecurringChargesTool;
            const recurringService = yield* RecurringService;
            const rates = yield* ExchangeRateRepository;
            const { euro } = yield* seedEuroHryvniaAccounts();
            const foreign = yield* seed.instrument({ code: 'XFX', name: 'Unquoted currency', type: InstrumentTypeEnum.FIAT });
            const wallet = yield* seed.account({ instrumentId: foreign.id, type: AccountTypeEnum.BANK });

            yield* Effect.forEach([0, 1, 2, 3, 4], month => spend(wallet.id, 500, 'NETFLIX', new Date(2026, month, 18, 12)));
            yield* recurringService.detect(FINANCE_NOW);

            const missing = yield* tool.run({});

            expect(missing).toMatchObject({ note: 'CANNOT_CALCULATE_WITH_MISSING_EXCHANGE_RATES', summary: [], rows: [], visual: null });

            yield* rates.bulkUpsert([{ baseInstrumentId: foreign.id, quoteInstrumentId: euro.id, rate: 0.02, source: 'test' }]);

            const converted = yield* tool.run({});

            expect(toFieldRecord(converted.summary)).toMatchObject({ monthly_total: '€10.00', due_total: '€10.00' });
            expect(converted.visual).toMatchObject({ rows: [{ amount: convertToMicroUnits(10) }] });
        }).pipe(Effect.provide(toolLayer))
    );

    it.effect('keeps verified bills when a manual charge outside the fortnight lacks a rate', () =>
        Effect.gen(function* () {
            const tool = yield* RecurringChargesTool;
            const recurringService = yield* RecurringService;
            yield* seedFinanceSnapshotFixture();
            const foreign = yield* seed.instrument({ code: 'XFX', name: 'Unquoted currency', type: InstrumentTypeEnum.FIAT });

            yield* recurringService.createManual({
                title: 'Insurance',
                kind: RecurringSeriesKindEnum.EXPENSE,
                amount: convertToMicroUnits(500),
                instrumentId: foreign.id,
                cadenceUnit: RecurringCadenceUnitEnum.MONTH,
                cadenceInterval: 1,
                anchorDate: new Date(2026, 4, 29)
            });

            const result = yield* tool.run({});

            expect(toFieldRecord(result.summary)).not.toHaveProperty('monthly_total');
            expect(toFieldRecord(result.summary)).toMatchObject({ due_total: '€12.00', due_count_next_14_days: '1', name: 'NETFLIX' });
            expect(result.rows).toEqual([]);
            expect(result.visual).toMatchObject({ rows: [{ title: 'NETFLIX' }] });
            expect(result.note).toBe('MISSING_MONTHLY_EXCHANGE_RATES');
        }).pipe(Effect.provide(toolLayer))
    );

    it.effect('says so when there are no recurring expenses', () =>
        Effect.gen(function* () {
            const tool = yield* RecurringChargesTool;

            const result = yield* tool.run({});

            expect(toFieldRecord(result.summary)).toEqual({ monthly_total: '$0.00', due_count_next_14_days: '0', due_total: '$0.00' });
            expect(result.rows).toEqual([]);
            expect(result.visual).toBeNull();
            expect(result.note).toBe('NO_ACTIVE_RECURRING_EXPENSES');
        }).pipe(Effect.provide(toolLayer))
    );
});
