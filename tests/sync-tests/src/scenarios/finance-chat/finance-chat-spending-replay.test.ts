import {
    BudgetRolloverModeEnum,
    RecurringCadenceUnitEnum,
    RecurringSeriesKindEnum,
    TransactionEntryEntityTable,
    convertToMicroUnits
} from '@budgie/contracts';
import {
    APPLE_FOUNDATION_FINANCE_CHAT_PROFILE,
    BUDGIE_LITE_FINANCE_CHAT_PROFILE,
    FinanceChatEventEnum,
    FinanceChatModel,
    FinanceChatService,
    FinanceChatToolEnum,
    FinanceChatVisualKindEnum,
    SpendingTrendTool,
    estimateFinanceChatTokens,
    financeToolsetLayer
} from '@budgie/finance-chat';
import { RecurringService } from '@budgie/recurring';
import { describe, expect, it } from '@effect/vitest';
import { eq } from 'drizzle-orm';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Ref from 'effect/Ref';
import * as Stream from 'effect/Stream';

import {
    FINANCE_NOW,
    GROCERIES_ID,
    createFinanceBudget,
    earn,
    financeToolTestLayer,
    freezeDateClock,
    juneAt,
    runRefundScenario,
    seed,
    seedEuroHryvniaAccounts,
    spend,
    testDb,
    toFieldRecord
} from '../../harness';

import { replayLayer, runReplay } from './run-finance-replay';
import { verifyAmounts } from './score-finance-replay';

const profiles = [
    { name: 'Apple', profile: APPLE_FOUNDATION_FINANCE_CHAT_PROFILE },
    { name: 'Budgie Lite', profile: BUDGIE_LITE_FINANCE_CHAT_PROFILE }
];

const SUBSCRIPTIONS_ID = 23;
const TRAVEL_ID = 29;

const seedSpendingReplay = Effect.fnUntraced(function* () {
    const { euro, euroAccount } = yield* seedEuroHryvniaAccounts();
    const rent = yield* seed.category('Rent');
    const restaurants = yield* seed.category('Restaurants');
    const transport = yield* seed.category('Transport');
    const health = yield* seed.category('Health');
    const electronics = yield* seed.category('Electronics');
    const recurring = yield* RecurringService;
    const bills = [
        ['Rent', 900, 2, rent.id],
        ['City Gym', 35, 3, SUBSCRIPTIONS_ID],
        ['Netflix', 15.99, 5, SUBSCRIPTIONS_ID],
        ['Spotify', 10.99, 7, SUBSCRIPTIONS_ID],
        ['Adobe', 24, 25, SUBSCRIPTIONS_ID]
    ] as const;

    yield* spend(euroAccount.id, 320, 'Smile Dental', new Date(2026, 2, 17, 12), { categoryId: health.id });
    yield* spend(euroAccount.id, 640, 'Booking.com', new Date(2026, 3, 22, 12), { categoryId: TRAVEL_ID });
    yield* spend(euroAccount.id, 1299, 'Apple Store', new Date(2026, 4, 21, 12), { categoryId: electronics.id });

    const meals = [
        [90, 60, 60],
        [90, 60, 60],
        [90, 60, 60],
        [90, 90, 90],
        [100, 130, 130],
        [110, 80, 110]
    ];

    for (const [month, [silpo, trattoria, sushi]] of meals.entries()) {
        const june = month === 5;
        const date = (day: number) => new Date(2026, month, day, 12);
        const expense = (day: number, title: string, amount: number, categoryId: number) =>
            spend(euroAccount.id, amount, title, date(day), { categoryId });

        yield* earn(euroAccount.id, 3200, 'ACME SALARY', date(1));

        for (const [title, amount, day, categoryId] of bills) {
            yield* expense(title === 'Adobe' ? 11 : day, title, title === 'Netflix' && month < 3 ? 12.99 : amount, categoryId);
        }

        for (const day of june ? [4, 12] : [4, 11, 18, 25]) {
            yield* expense(day, 'Silpo', silpo, GROCERIES_ID);
        }

        yield* expense(6, 'Trattoria Roma', trattoria, restaurants.id);
        yield* expense(13, 'Sushi Bar', sushi, restaurants.id);
        yield* expense(8, 'Starbucks', 5, restaurants.id);

        if (!june) {
            yield* expense(20, 'Starbucks', 5, restaurants.id);
        }

        yield* expense(3, 'Metro', june ? 30 : 40, transport.id);
        yield* expense(9, 'Uber', june ? 45 : 60, transport.id);
    }

    yield* createFinanceBudget(euro.id, {
        overallLimit: convertToMicroUnits(2000),
        otherLimit: convertToMicroUnits(1280),
        categoryLimits: [
            [GROCERIES_ID, 400],
            [restaurants.id, 200],
            [transport.id, 120]
        ].map(([categoryId, limit]) => ({
            categoryId,
            limitAmount: convertToMicroUnits(limit),
            rolloverMode: BudgetRolloverModeEnum.NONE
        }))
    });

    for (const [title, amount, day, categoryId] of bills) {
        yield* recurring.createManual({
            kind: RecurringSeriesKindEnum.EXPENSE,
            title,
            amount: convertToMicroUnits(amount),
            instrumentId: euro.id,
            cadenceUnit: RecurringCadenceUnitEnum.MONTH,
            cadenceInterval: 1,
            anchorDate: new Date(2026, 4, day),
            categoryId,
            accountId: euroAccount.id
        });
    }
});

const questions = [
    ['How much did I spend this month?', FinanceChatToolEnum.SPENDING_SUMMARY, '€1,475.98'],
    ['What did I spend the most on this month?', FinanceChatToolEnum.SPENDING_SUMMARY, 'Rent', '€900.00'],
    ['Am I on budget?', FinanceChatToolEnum.BUDGET_STATUS, '€500.02', '€13.98'],
    ['Чи вкладаюсь я в бюджет?', FinanceChatToolEnum.BUDGET_STATUS, '€500,02', '€13,98'],
    ['Which bills are coming up?', FinanceChatToolEnum.RECURRING_CHARGES, 'Adobe', '€24.00', 'June 25'],
    ['Wie viel habe ich diesen Monat für Restaurants ausgegeben?', FinanceChatToolEnum.SPENDING_SUMMARY, 'Restaurants', '€195,00'],
    [
        'Why did I spend more in May than in April?',
        FinanceChatToolEnum.COMPARE_PERIODS,
        '+€779.00',
        'Electronics +€1,299.00',
        'Travel −€640.00',
        'Restaurants +€80.00',
        'Groceries +€40.00'
    ],
    [
        'What was my biggest purchase this year?',
        FinanceChatToolEnum.FIND_TRANSACTIONS,
        'Largest purchase after refunds',
        'Apple Store',
        '€1,299.00'
    ],
    ['How much did I spend at Starbucks this year?', FinanceChatToolEnum.SPENDING_SUMMARY, 'Starbucks', '€55.00'],
    ['How much did I spend on Starbucks this year?', FinanceChatToolEnum.SPENDING_SUMMARY, 'Starbucks', '€55.00'],
    ['¿Cuánto gasté en Starbucks este año?', FinanceChatToolEnum.SPENDING_SUMMARY, 'Starbucks', '€55,00'],
    ['How much did I spend at restaurants last month?', FinanceChatToolEnum.SPENDING_SUMMARY, 'Restaurants', '€270.00']
] as const;

describe('Ask Budgie spending replay', () => {
    freezeDateClock(FINANCE_NOW);

    it.effect.each(profiles)('answers from SQLite without generation for %s', ({ profile }) => {
        const model = Layer.succeed(FinanceChatModel, {
            profile: Effect.succeed(profile),
            countTokens: text => Effect.succeed(estimateFinanceChatTokens(text)),
            respond: request => Stream.die(`Unexpected generation for ${request.question}`)
        });
        const serviceLayer = FinanceChatService.layer.pipe(Layer.provide([model, financeToolsetLayer]));

        return Effect.gen(function* () {
            yield* seedSpendingReplay();
            const service = yield* FinanceChatService;
            const ask = Effect.fnUntraced(function* (
                question: string,
                tool: FinanceChatToolEnum,
                history: Parameters<typeof service.ask>[0]['history'] = []
            ) {
                const events = yield* Stream.runCollect(service.ask({ question, history, today: '2026-06-15', baseCurrency: 'EUR' }));
                const final = events.at(-1);

                if (final?.type !== FinanceChatEventEnum.ANSWER_DONE) {
                    return yield* Effect.die(`No answer for ${question}`);
                }

                expect(events).toMatchObject([
                    { type: FinanceChatEventEnum.TOOL_STARTED, tool },
                    { type: FinanceChatEventEnum.TEXT_SNAPSHOT, text: final.text },
                    { type: FinanceChatEventEnum.ANSWER_DONE, sources: [{ tool }] }
                ]);

                return final;
            });

            for (const [question, tool, ...facts] of questions) {
                const answer = yield* ask(question, tool);

                for (const fact of facts) {
                    expect(answer.text).toContain(fact);
                }
            }

            const trend = yield* ask('Show my spending by month.', FinanceChatToolEnum.SPENDING_TREND);

            expect(trend.text).toContain('€2,073.98');
            expect(trend.text).toContain('€3,054.98');
            expect(trend.sources[0].visual).toMatchObject({
                kind: FinanceChatVisualKindEnum.MONTHS,
                months: [1572.98, 1572.98, 1892.98, 2275.98, 3054.98, 1475.98].map(amount => ({ expense: convertToMicroUnits(amount) }))
            });

            const question = 'How much did I spend on restaurants last month?';
            const may = yield* ask(question, FinanceChatToolEnum.SPENDING_SUMMARY);

            expect(may.text).toContain('€270.00');
            expect(may.sources[0]).toMatchObject({
                resolvedNames: ['Restaurants'],
                resolvedPeriod: '2026-05-01..2026-05-31',
                spendingScope: { monthStart: '2026-05-01', filter: 'Restaurants' }
            });

            const april = yield* ask('And the month before?', FinanceChatToolEnum.SPENDING_SUMMARY, [
                { question, spendingScope: may.sources[0].spendingScope }
            ]);

            expect(april.text).toContain('€190.00');
            expect(april.sources[0]).toMatchObject({ resolvedNames: ['Restaurants'], resolvedPeriod: '2026-04-01..2026-04-30' });
        }).pipe(Effect.provide(financeToolTestLayer(serviceLayer)));
    });

    for (const { name, profile } of profiles) {
        it.effect(
            `scores the multilingual SQLite replay for ${name}`,
            () =>
                Effect.gen(function* () {
                    const calls = yield* Ref.make(0);
                    const failures = yield* seedSpendingReplay().pipe(
                        Effect.andThen(runReplay(name, calls)),
                        Effect.provide(replayLayer(profile, calls))
                    );

                    expect(failures).toEqual([]);
                }),
            60_000
        );

        it.effect(`accounts for changing income, refunds and incomplete valuation for ${name}`, () =>
            Effect.gen(function* () {
                const calls = yield* Ref.make(0);

                yield* Effect.gen(function* () {
                    const service = yield* FinanceChatService;
                    const ask = Effect.fnUntraced(function* () {
                        const events = yield* Stream.runCollect(
                            service.ask({
                                question: 'Why am I saving less this month?',
                                history: [],
                                today: '2026-06-15',
                                baseCurrency: 'USD'
                            })
                        );
                        const final = events.at(-1);

                        if (final?.type !== FinanceChatEventEnum.ANSWER_DONE) {
                            return yield* Effect.die('Expected a direct savings comparison');
                        }

                        const modelCalls = yield* Ref.get(calls);

                        expect(modelCalls).toBe(0);

                        return final;
                    });
                    yield* runRefundScenario({
                        expenseAmount: convertToMicroUnits(100),
                        refundAmounts: [convertToMicroUnits(40)],
                        expenseOperatedAt: juneAt(10)
                    });
                    const salaryAccount = yield* seed.account({ title: 'Salary' });
                    yield* earn(salaryAccount.id, 50, 'Salary', juneAt(1));

                    const missing = yield* ask();
                    expect(missing.sources).toEqual([]);
                    expect(missing.text).toContain('No comparison possible');
                    verifyAmounts(missing.text, []);

                    yield* earn(salaryAccount.id, 100, 'Salary', new Date(2026, 4, 1, 12));
                    const deficit = yield* ask();
                    expect(deficit.sources).toMatchObject([
                        {
                            tool: FinanceChatToolEnum.COMPARE_PERIODS,
                            resolvedPeriod: '2026-06-01..2026-06-15 vs 2026-05-01..2026-05-15'
                        }
                    ]);
                    expect(deficit.text.split('\n')[0]).toBe(
                        'Net savings fell by $110.00 compared with the same period last month. Income fell by $50.00 and spending rose by $60.00.'
                    );
                    verifyAmounts(deficit.text, ['$110.00', '$50.00', '$60.00', '-$10.00', '$100.00', '+$60.00']);

                    const instrument = yield* seed.instrument({ code: 'XTS', name: 'Unvalued', symbol: 'X' });
                    const foreign = yield* seed.account({ instrumentId: instrument.id });
                    const taxi = yield* spend(foreign.id, 75, 'Taxi', juneAt(12));
                    yield* testDb
                        .update(TransactionEntryEntityTable)
                        .set({ baseInstrumentId: null, baseExchangeRate: null, baseAmount: null })
                        .where(eq(TransactionEntryEntityTable.transactionId, taxi.id));
                    const incomplete = yield* ask();
                    expect(incomplete.sources).toEqual([]);
                    expect(incomplete.text).toContain('could not be valued');
                    verifyAmounts(incomplete.text, []);
                }).pipe(Effect.provide(replayLayer(profile, calls)));
            })
        );
    }

    it.effect('averages completed grocery months and keeps genuinely duplicate categories ambiguous', () =>
        Effect.gen(function* () {
            yield* seedSpendingReplay();
            const tool = yield* SpendingTrendTool;
            const result = yield* tool.run({ filter: 'Groceries' });

            expect(result.resolvedNames).toEqual(['Groceries']);
            expect(toFieldRecord(result.summary)).toMatchObject({ average_spent_per_month: '€368.00' });
            expect(toFieldRecord(result.rows[0])).toEqual({ month: '2026-06', spent: '€220.00' });
            expect(result.visual).toMatchObject({ kind: FinanceChatVisualKindEnum.MONTHS, showIncome: false });

            yield* seed.category('Groceries');

            expect(yield* tool.run({ filter: 'Groceries' })).toMatchObject({ note: 'AMBIGUOUS_FILTER_ASK_USER', visual: null });
        }).pipe(Effect.provide(financeToolTestLayer(SpendingTrendTool.layer)))
    );
});
