import { convertToMicroUnits } from '@budgie/contracts';
import {
    BUDGIE_LITE_FINANCE_CHAT_PROFILE,
    FinanceChatEventEnum,
    FinanceChatModel,
    FinanceChatService,
    FinanceChatToolEnum,
    FinanceChatVisualKindEnum,
    FinanceInsightKindEnum,
    estimateFinanceChatTokens,
    financeToolsetLayer
} from '@budgie/finance-chat';
import { TransferConsolidationService } from '@budgie/ledger';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Stream from 'effect/Stream';

import { isDefined } from '@rnw-community/shared';

import {
    FINANCE_NOW,
    earn,
    financeToolTestLayer,
    freezeDateClock,
    juneAt,
    seed,
    seedEuroHryvniaAccounts,
    seedFinanceSnapshotFixture,
    spend
} from '../../harness';
import { seedRefundedExpense } from '../../harness/seed/seed-refund-fixture';

const model = Layer.succeed(FinanceChatModel, {
    profile: Effect.succeed(BUDGIE_LITE_FINANCE_CHAT_PROFILE),
    countTokens: text => Effect.succeed(estimateFinanceChatTokens(text)),
    respond: request => Stream.die(`Unexpected generation for ${request.question}`)
});
const serviceLayer = financeToolTestLayer(FinanceChatService.layer.pipe(Layer.provide([model, financeToolsetLayer])));
const change = 'Why am I saving less this month?';
const today = '2026-06-15';
const RESTAURANTS_CATEGORY_ID = 12;

const dates = new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric', year: 'numeric' });
const windowLabel = (month: number, lastDay: number) =>
    dates.formatRange(new Date(2026, month - 1, 1, 12), new Date(2026, month - 1, lastDay, 12));

const ask = Effect.fnUntraced(function* (
    question: string,
    day: string,
    history: Parameters<typeof FinanceChatService.Service.ask>[0]['history'] = []
) {
    const service = yield* FinanceChatService;
    const events = yield* Stream.runCollect(service.ask({ question, today: day, baseCurrency: 'EUR', history }));
    const answer = events.at(-1);

    if (answer?.type !== FinanceChatEventEnum.ANSWER_DONE) {
        return yield* Effect.die(`No answer for ${question}`);
    }

    return answer;
});

const seedPaydays = Effect.fnUntraced(function* () {
    const { euroAccount } = yield* seedEuroHryvniaAccounts();
    const category = yield* seed.category('Lunch');

    for (const [month, day, amount] of [
        [2, 28, 200],
        [3, 29, 100],
        [3, 30, 50],
        [3, 31, 25],
        [4, 30, 60]
    ]) {
        yield* earn(euroAccount.id, amount, 'Salary', new Date(2026, month - 1, day, 12));
    }

    for (const [month, amount] of [
        [2, 50],
        [3, 125],
        [4, 125]
    ]) {
        yield* spend(euroAccount.id, amount, 'Cafe', new Date(2026, month - 1, 5, 12), { categoryId: category.id });
    }
});

for (const [day, expectedNet, expectedChange, income] of [
    [29, '-€25.00', 'Net savings fell by €175.00.', '€100.00'],
    [30, '€25.00', 'You saved €125.00 less.', '€50.00'],
    [31, '€50.00', 'You saved €100.00 less.', '€25.00']
] as const) {
    describe(`Savings on March ${day} after a short February`, () => {
        freezeDateClock(new Date(2026, 2, day, 12));

        it.effect('includes pay through today and separates income and spending changes', () =>
            Effect.gen(function* () {
                yield* seedPaydays();
                const date = `2026-03-${day}`;
                const answer = yield* ask(change, date);

                expect(answer.sources).toMatchObject([
                    {
                        tool: FinanceChatToolEnum.COMPARE_PERIODS,
                        resolvedPeriod: `2026-03-01..${date} vs 2026-02-01..2026-02-28`,
                        insightScope: { kind: FinanceInsightKindEnum.CHANGE, from: '2026-03-01', to: date, today: date }
                    }
                ]);
                expect(answer.text.split('\n')[0]).toBe(`${expectedChange} Income fell by ${income} and spending rose by €75.00.`);
                expect(answer.text).toContain(`${windowLabel(3, day)} · ${expectedNet}\n`);
                expect(answer.text).toContain(`${windowLabel(2, 28)} · €150.00\n`);
                expect(answer.text).toContain('\nSavings\n');
                expect(answer.text).toContain('Lunch · +€75.00');
                expect(answer.text).toContain('different numbers of days');
            }).pipe(Effect.provide(serviceLayer))
        );
    });
}

describe('Savings on April 30', () => {
    freezeDateClock(new Date(2026, 3, 30, 12));

    it.effect('keeps both completed months including the final March salary', () =>
        Effect.gen(function* () {
            yield* seedPaydays();
            const answer = yield* ask(change, '2026-04-30');

            expect(answer.sources[0].resolvedPeriod).toBe('2026-04-01..2026-04-30 vs 2026-03-01..2026-03-31');
            expect(answer.text.split('\n')[0]).toBe('Net savings fell by €115.00. Income fell by €115.00 and spending was unchanged.');
            expect(answer.text).toContain(`${windowLabel(4, 30)} · -€65.00\n`);
            expect(answer.text).toContain(`${windowLabel(3, 31)} · €50.00\n`);
        }).pipe(Effect.provide(serviceLayer))
    );
});

describe('Savings evidence and follow-ups', () => {
    freezeDateClock(FINANCE_NOW);

    it.effect('renders the same verified savings and cut tables directly and from an adjacent snapshot', () =>
        Effect.gen(function* () {
            const { euroAccount } = yield* seedEuroHryvniaAccounts();
            const prior = new Date(2026, 4, 2, 12);

            yield* earn(euroAccount.id, 100, 'Pay', prior);
            yield* spend(euroAccount.id, 20, 'Lunch', prior, { categoryId: RESTAURANTS_CATEGORY_ID });
            yield* earn(euroAccount.id, 30, 'Pay', juneAt(2));
            yield* spend(euroAccount.id, 80, 'Lunch', juneAt(4), { categoryId: RESTAURANTS_CATEGORY_ID });

            for (const question of [change, 'What if I cut spending on Restaurants & Cafes by 50%?']) {
                const ordinary = yield* ask(question, today);
                const direct = yield* ask(`${question} Show it in a table.`, today);
                const [source] = ordinary.sources;
                const tableSnapshot = { source, today, baseCurrency: 'EUR' };
                const adjacent = yield* ask('Put that in a table', today, [{ question, tableSnapshot }]);

                expect(source.table).toBeUndefined();
                expect(adjacent).toEqual(direct);
                expect(direct.sources).toEqual([{ ...source, table: true }]);
                if (question === change) {
                    expect(direct.text).toBe('Savings · EUR');
                    expect(source.visual).toMatchObject({
                        rows: [
                            { title: windowLabel(6, 15), amount: convertToMicroUnits(-50), formatted: '-€50.00' },
                            { title: windowLabel(5, 15), amount: convertToMicroUnits(80), formatted: '€80.00' },
                            { title: 'Change in savings', amount: convertToMicroUnits(-130), formatted: '-€130.00' },
                            { title: 'Change in income', amount: convertToMicroUnits(-70), formatted: '-€70.00' },
                            { title: 'Change in spending', amount: convertToMicroUnits(60), formatted: '+€60.00' }
                        ]
                    });
                } else {
                    expect(direct.text).toBe(`50% less spending on Restaurants & Cafes, all else unchanged.\n${windowLabel(6, 15)} · EUR`);
                    expect(source.visual).toMatchObject({
                        rows: [
                            { title: 'Original category spending', amount: convertToMicroUnits(80), formatted: '€80.00' },
                            { title: 'Actual savings', amount: convertToMicroUnits(-50), formatted: '-€50.00' },
                            { title: 'Additional savings', amount: convertToMicroUnits(40), formatted: '+€40.00' },
                            { title: 'Hypothetical savings', amount: convertToMicroUnits(-10), formatted: '-€10.00' }
                        ]
                    });
                }

                if (source.visual?.kind !== FinanceChatVisualKindEnum.AMOUNTS) {
                    return yield* Effect.die('Expected table evidence');
                }

                for (const mismatch of [
                    { periods: [] },
                    { resolvedPeriod: null },
                    { tool: FinanceChatToolEnum.BUDGET_STATUS },
                    { visual: { ...source.visual, currencyCode: 'USD' } }
                ]) {
                    const invalid = yield* ask('As a table', today, [
                        {
                            question,
                            tableSnapshot: { ...tableSnapshot, source: { ...source, ...mismatch } }
                        }
                    ]);

                    expect(invalid.sources).toEqual([]);
                    expect(invalid.text).not.toContain('€');
                }
            }
        }).pipe(Effect.provide(serviceLayer))
    );

    it.effect('labels the actual inclusive fortnight and totals only bills due in that window', () =>
        Effect.gen(function* () {
            yield* seedFinanceSnapshotFixture();
            const bills = yield* ask('Show my upcoming bills in a table', today);

            expect(bills.text).toBe(`Bills due in the next 14 days\n${dates.formatRange(juneAt(15), juneAt(28))} · EUR`);
            expect(bills.sources).toMatchObject([
                {
                    table: true,
                    visual: { total: convertToMicroUnits(12), rows: [{ title: 'NETFLIX', amount: convertToMicroUnits(12) }] }
                }
            ]);
        }).pipe(Effect.provide(serviceLayer))
    );

    it.effect('rounds a half cent once, then starts the next cut from actuals and keeps gaps out of charts', () =>
        Effect.gen(function* () {
            const { euroAccount } = yield* seedEuroHryvniaAccounts();
            const category = yield* seed.category('Lunch');
            const question = 'What if I cut Lunch spending in half?';

            yield* spend(euroAccount.id, 0.01, 'Cafe', juneAt(4), { categoryId: category.id });

            const half = yield* ask(question, today);
            const scope = half.sources[0]?.insightScope;

            if (!isDefined(scope)) {
                return yield* Effect.die('Expected verified cut dates');
            }

            expect(scope).toEqual({ kind: FinanceInsightKindEnum.CUT, today, from: '2026-06-01', to: today });
            expect(half.text).toContain('Actual savings · -€0.01');
            expect(half.text.split('\n')[0]).toBe('You would save €0.01 more, bringing net savings to €0.00.');

            const expired = yield* ask('What if I cut Lunch spending by 20%?', today, [
                { question, insightScope: { ...scope, today: '2026-06-14', to: '2026-06-14' } }
            ]);

            expect(expired.sources).toEqual([]);
            expect(expired.text).not.toContain('€');

            const history = [{ question, insightScope: scope }];
            const smaller = yield* ask('What if I cut Lunch spending by 20%?', today, history);
            const actuals = yield* ask('Show me the last six months.', today, history);

            expect(smaller.sources[0].visual).toMatchObject({
                rows: [{ formatted: '€0.01' }, { formatted: '-€0.01' }, { amount: 0, formatted: '€0.00' }, { formatted: '-€0.01' }]
            });
            expect(smaller.text.split('\n')[0]).toBe('After rounding, the cut would add €0.00. Net savings would stay at -€0.01.');
            expect(actuals.text.split('\n')[0]).toBe('Actual savings (income minus spending)');
            expect(actuals.text).toContain('Excludes the hypothetical cut.');
            const standalone = yield* ask('Show my savings for the last six months', today);

            expect(standalone.text).toBe(actuals.text.replace('Excludes the hypothetical cut.\n', ''));
            expect(actuals.text).toContain('May 2026 · No activity recorded');
            expect(actuals.text).toContain('June 2026 (month to date) · -€0.01');
            expect(actuals.sources[0].visual).toBeNull();
        }).pipe(Effect.provide(serviceLayer))
    );

    it.effect('shows the remaining deficit after a cut that would only partly offset it', () =>
        Effect.gen(function* () {
            const { euroAccount } = yield* seedEuroHryvniaAccounts();
            const category = yield* seed.category('Lunch');

            yield* earn(euroAccount.id, 2, 'Pay', juneAt(1));
            yield* spend(euroAccount.id, 10, 'Cafe', juneAt(4), { categoryId: category.id });

            const answer = yield* ask('What if I cut Lunch spending in half?', today);
            expect(answer.text.split('\n')).toEqual([
                'You would save €5.00 more, bringing net savings to -€3.00.',
                '50% less spending on Lunch, all else unchanged.',
                '',
                windowLabel(6, 15),
                'Original category spending · €10.00',
                'Actual savings · -€8.00'
            ]);
        }).pipe(Effect.provide(serviceLayer))
    );

    it.effect('distinguishes unchanged savings from unchanged cash flows and corrects the premise', () =>
        Effect.gen(function* () {
            const { euroAccount } = yield* seedEuroHryvniaAccounts();
            const may = new Date(2026, 4, 3, 12);

            for (const date of [may, juneAt(3)]) {
                yield* earn(euroAccount.id, 100, 'Pay', date);
                yield* spend(euroAccount.id, 120, 'Cafe', date);
            }

            const unchanged = yield* ask(change, today);
            expect(unchanged.text.split('\n')[0]).toBe(
                'Net savings, income and spending were unchanged compared with the same period last month.'
            );
            expect(unchanged.text.match(/-€20\.00/gu)).toHaveLength(2);

            yield* earn(euroAccount.id, 25, 'Bonus', juneAt(5));
            yield* spend(euroAccount.id, 25, 'Cafe', juneAt(6));
            const offset = yield* ask(change, today);
            expect(offset.text.split('\n')[0]).toBe(
                'Net savings stayed the same compared with the same period last month. Income rose by €25.00 and spending rose by €25.00.'
            );

            yield* spend(euroAccount.id, 30, 'Groceries', may);
            const improvement = yield* ask(change, today);
            expect(improvement.text.split('\n')[0]).toBe(
                'Net savings rose by €30.00 compared with the same period last month. Income rose by €25.00 and spending fell by €5.00.'
            );
            expect(improvement.text).toContain(' · -€20.00');
            expect(improvement.text).toContain(' · -€50.00');
        }).pipe(Effect.provide(serviceLayer))
    );

    it.effect('counts a posted refund once and excludes a future refund from its original purchase', () =>
        Effect.gen(function* () {
            const { euro, euroAccount } = yield* seedEuroHryvniaAccounts();
            const card = yield* seed.account({ externalId: 'mono-card', instrumentId: euro.id });
            const consolidation = yield* TransferConsolidationService;

            yield* earn(euroAccount.id, 100, 'Salary', new Date(2026, 4, 2, 12));
            yield* earn(euroAccount.id, 100, 'Salary', juneAt(2));
            yield* seedRefundedExpense({
                accountId: card.id,
                expenseAmount: convertToMicroUnits(80),
                refundAmounts: [convertToMicroUnits(30), convertToMicroUnits(10)],
                expenseOperatedAt: juneAt(13),
                refundDelaySeconds: 2 * 86_400
            });
            const consolidationResult = yield* consolidation.consolidate(null);

            expect(consolidationResult).toMatchObject({ consolidated: 1 });

            const answer = yield* ask('What stood out in my spending this month?', today);

            expect(answer.sources[0].insightKind).toBe(FinanceInsightKindEnum.NOTABLE);
            expect(answer.text.split('\n')[0]).toBe(
                'You saved €50.00 less than at this point last month. Income was unchanged and spending rose by €50.00.'
            );
            expect(answer.text).toContain('STARBUCKS #1234 · €50.00');
        }).pipe(Effect.provide(serviceLayer))
    );

    it.effect('keeps a single category available on demand and distinguishes no activity from zero spending', () =>
        Effect.gen(function* () {
            const { euroAccount } = yield* seedEuroHryvniaAccounts();
            const category = yield* seed.category('Food');

            yield* spend(euroAccount.id, 12, 'Lunch', juneAt(8), { categoryId: category.id });

            const starter = yield* ask('What did I spend the most on this month?', today);
            const question = 'Show my spending by category this month';
            const ordinary = yield* ask(question, today);
            const direct = yield* ask('Show my spending by category this month in a table', today);
            const followUp = yield* ask('Put that in a table', today, [
                {
                    question,
                    tableSnapshot: { source: ordinary.sources[0], today, baseCurrency: 'EUR' }
                }
            ]);

            expect(ordinary.sources).toEqual(starter.sources);
            expect(ordinary.sources[0].table).toBeUndefined();
            expect(direct.text).toBe(`Spending by category\n${windowLabel(6, 30)} · EUR`);
            expect(direct.sources).toMatchObject([
                {
                    table: true,
                    visual: {
                        kind: FinanceChatVisualKindEnum.AMOUNTS,
                        total: convertToMicroUnits(12),
                        rows: [{ title: 'Food', amount: convertToMicroUnits(12), limit: null }]
                    }
                }
            ]);
            expect(followUp).toEqual(direct);

            const empty = yield* ask('Show my spending by category last month in a table', today);
            const bills = yield* ask('Show my upcoming bills in a table', today);

            expect(empty.text).toBe('May 1, 2026 – May 31, 2026\nNo matching transactions.');
            expect(empty.sources).toMatchObject([{ visual: null, resolvedPeriod: '2026-05-01..2026-05-31' }]);
            expect(bills.text).toBe('No recurring bills are expected in the next 14 days.');
            expect(bills.sources).toMatchObject([{ visual: null }]);
        }).pipe(Effect.provide(serviceLayer))
    );

    it.effect('shows the Statistics month-end cutoff in monthly tables', () =>
        Effect.gen(function* () {
            const { euroAccount } = yield* seedEuroHryvniaAccounts();

            yield* spend(euroAccount.id, 25, 'Previous month', new Date(2026, 4, 2, 12));
            yield* spend(euroAccount.id, 50, 'Current expense', juneAt(10));
            yield* spend(euroAccount.id, 1000, 'Future expense', juneAt(25));
            const monthly = yield* ask('Monthly spending in a table', today);
            const chart = yield* ask('Show my spending by month.', today);

            expect(monthly.text).toBe(`Monthly income and spending\n${dates.formatRange(new Date(2026, 4, 1, 12), juneAt(30))} · EUR`);
            expect(monthly.sources[0].visual).toEqual(chart.sources[0].visual);
            expect(monthly.sources).toMatchObject([
                {
                    tool: FinanceChatToolEnum.SPENDING_TREND,
                    table: true,
                    resolvedPeriod: '2026-05-01..2026-06-30',
                    visual: {
                        kind: FinanceChatVisualKindEnum.MONTHS,
                        months: [
                            { month: '2026-05', expense: convertToMicroUnits(25) },
                            { month: '2026-06', expense: convertToMicroUnits(1050) }
                        ]
                    }
                }
            ]);
        }).pipe(Effect.provide(serviceLayer))
    );

    it.effect('aligns a completed month to the incomplete month regardless of comparison order', () =>
        Effect.gen(function* () {
            const { euroAccount } = yield* seedEuroHryvniaAccounts();

            yield* earn(euroAccount.id, 200, 'Pay', new Date(2026, 4, 5, 12));
            yield* spend(euroAccount.id, 50, 'Early May', new Date(2026, 4, 10, 12));
            yield* spend(euroAccount.id, 300, 'Late May', new Date(2026, 4, 25, 12));
            yield* earn(euroAccount.id, 200, 'Pay', juneAt(5));
            yield* spend(euroAccount.id, 100, 'June', juneAt(10));

            const juneVsMay = yield* ask('Why did I save more in June than in May?', today);
            const mayVsJune = yield* ask('Why did I save less in May than in June?', today);

            expect(juneVsMay.sources[0].resolvedPeriod).toBe('2026-06-01..2026-06-15 vs 2026-05-01..2026-05-15');
            expect(mayVsJune.sources[0].resolvedPeriod).toBe('2026-05-01..2026-05-15 vs 2026-06-01..2026-06-15');
            expect(juneVsMay.text.split('\n')[0]).toBe(
                'You saved €50.00 less than at this point last month. Income was unchanged and spending rose by €50.00.'
            );
            expect(mayVsJune.text.split('\n')[0]).toBe('You saved €50.00 more. Income was unchanged and spending fell by €50.00.');
        }).pipe(Effect.provide(serviceLayer))
    );

    it.effect('returns no reusable evidence for a missing period or unconfirmed foreign valuation', () =>
        Effect.gen(function* () {
            const { euro, euroAccount, hryvniaAccount } = yield* seedEuroHryvniaAccounts();

            yield* earn(euroAccount.id, 100, 'Salary', juneAt(2));

            const missing = yield* ask(change, today);

            const table = yield* ask(`${change} Show it in a table.`, today);

            expect(table).toEqual(missing);
            expect(missing.text).toContain('No comparison possible');
            expect(missing.sources).toEqual([]);

            yield* seed.valuedIncome({
                accountId: hryvniaAccount.id,
                amount: convertToMicroUnits(2100),
                title: 'Unconfirmed',
                operatedAt: new Date(2026, 4, 2, 12),
                baseInstrumentId: euro.id,
                baseExchangeRate: null,
                baseAmount: convertToMicroUnits(42)
            });

            for (const question of [change, 'Show my savings for the last six months.']) {
                const answer = yield* ask(question, today);

                expect(answer.text).toContain('Some amounts could not be valued');
                expect(answer.text).not.toContain('€');
                expect(answer.sources).toEqual([]);
            }
        }).pipe(Effect.provide(serviceLayer))
    );
});
