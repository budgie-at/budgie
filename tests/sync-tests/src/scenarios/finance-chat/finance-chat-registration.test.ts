import { messages as german } from '@app/i18n/locales/de/messages';
import { messages as english } from '@app/i18n/locales/en/messages';
import { messages as spanish } from '@app/i18n/locales/es/messages';
import { messages as french } from '@app/i18n/locales/fr/messages';
import { messages as ukrainian } from '@app/i18n/locales/uk/messages';
import { AiModelUnavailableReasonEnum, LanguageEnum, SettingsEntityTable } from '@budgie/contracts';
import { FinanceChatEventEnum, FinanceChatService, FinanceChatToolEnum } from '@budgie/finance-chat';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Stream from 'effect/Stream';

import { isDefined, isString } from '@rnw-community/shared';

import { FINANCE_NOW, freezeDateClock, juneAt, seed, seedFinanceSnapshotFixture, spend, testDb, TestLayer } from '../../harness';

import type { Messages } from '@lingui/core';

const catalogs = {
    [LanguageEnum.DE]: german,
    [LanguageEnum.EN]: english,
    [LanguageEnum.ES]: spanish,
    [LanguageEnum.FR]: french,
    [LanguageEnum.UK]: ukrainian
} satisfies Record<LanguageEnum, Messages>;

const translatedQuestions = (prompt: string) => {
    const id = Object.keys(english).find(key => english[key][0] === prompt);

    if (!isDefined(id)) {
        return [];
    }

    return Object.values(LanguageEnum).flatMap(language => {
        const question = catalogs[language][id]?.[0];

        return isString(question) ? [{ language, question }] : [];
    });
};

const ask = Effect.fnUntraced(function* (question: string, history: Parameters<typeof FinanceChatService.Service.ask>[0]['history'] = []) {
    const service = yield* FinanceChatService;
    const events = service.ask({ question, history, today: '2026-06-15', baseCurrency: 'EUR', language: LanguageEnum.EN });
    const final = (yield* Stream.runCollect(events)).at(-1);

    if (final?.type !== FinanceChatEventEnum.ANSWER_DONE) {
        return yield* Effect.die('Expected a direct spending answer');
    }

    return { question, answer: final.text, sources: final.sources, spendingScope: final.sources.at(0)?.spendingScope };
});

describe('finance chat runtime registration', () => {
    freezeDateClock(FINANCE_NOW);

    it.effect.each([
        { prompt: 'What did I spend the most on this month?', tool: FinanceChatToolEnum.SPENDING_SUMMARY, facts: ['Food', 130, 170] },
        { prompt: 'Am I on budget?', tool: FinanceChatToolEnum.BUDGET_STATUS, facts: [170, 1000, 818] },
        { prompt: 'Which bills are coming up?', tool: FinanceChatToolEnum.RECURRING_CHARGES, facts: ['NETFLIX', 12] },
        { prompt: 'Show my spending by month.', tool: FinanceChatToolEnum.SPENDING_TREND, facts: [170, 260] }
    ])('answers every translation of a starter with live data when the model is unavailable: %s', ({ prompt, tool, facts }) =>
        Effect.gen(function* () {
            yield* seedFinanceSnapshotFixture();
            const service = yield* FinanceChatService;
            const answers = new Set<string>();

            for (const { language, question } of translatedQuestions(prompt)) {
                if (language === LanguageEnum.FR && tool === FinanceChatToolEnum.SPENDING_TREND) {
                    expect(question).toBe('Montrez-moi mes dépenses par mois.');
                }

                const events = yield* service
                    .ask({ history: [], question, today: '2026-06-15', baseCurrency: 'EUR' })
                    .pipe(Stream.runCollect);
                const final = events.at(-1);

                expect(events).toMatchObject([
                    { type: FinanceChatEventEnum.TOOL_STARTED, tool },
                    { type: FinanceChatEventEnum.TEXT_SNAPSHOT },
                    { type: FinanceChatEventEnum.ANSWER_DONE, sources: [{ tool }] }
                ]);

                if (final?.type === FinanceChatEventEnum.ANSWER_DONE) {
                    expect(events[1]).toMatchObject({ text: final.text });

                    const digits = new Intl.NumberFormat(language, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

                    for (const fact of facts) {
                        expect(final.text).toContain(isString(fact) ? fact : `€${digits.format(fact)}`);
                    }

                    if (tool === FinanceChatToolEnum.SPENDING_SUMMARY) {
                        expect(final.text).toContain(new Intl.NumberFormat(language, { style: 'percent' }).format(130 / 170));
                    }

                    answers.add(final.text);
                }
            }

            expect(answers.size).toBe(Object.keys(catalogs).length);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('chains verified monthly scopes and never switches an empty category to a same-named merchant', () =>
        Effect.gen(function* () {
            const { euroAccount, food, transport } = yield* seedFinanceSnapshotFixture();
            yield* spend(euroAccount.id, 95, 'Bakery', new Date(2026, 3, 10), { categoryId: food.id });
            yield* spend(euroAccount.id, 55, 'Lunch', new Date(2026, 2, 10), { categoryId: food.id });
            yield* spend(euroAccount.id, 999, 'Food', new Date(2026, 1, 10), { categoryId: transport.id });

            const may = yield* ask('What did I spend on food last month?');
            const april = yield* ask('And the month before?', [may]);
            const march = yield* ask('And the month before?', [may, april]);
            const february = yield* ask('And the month before?', [march]);

            expect(may.spendingScope).toMatchObject({ monthStart: '2026-05-01', filter: 'Food', categoryId: food.id });
            expect(may.answer).toContain('€200.00');
            expect(april.answer).toContain('€95.00');
            expect(march.answer).toContain('€55.00');
            expect(march.spendingScope).toMatchObject({ monthStart: '2026-03-01', filter: 'Food', categoryId: food.id });
            expect(february.spendingScope).toMatchObject({ monthStart: '2026-02-01', filter: 'Food', categoryId: food.id });
            expect(february.answer).toContain('No matching transactions.');
            expect(february.answer).not.toContain('999');
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('clarifies an absent merchant on follow-up and still reports a missing rate for a verified match', () =>
        Effect.gen(function* () {
            const { euroAccount } = yield* seedFinanceSnapshotFixture();
            yield* spend(euroAccount.id, 17, 'Ашан', juneAt(9));
            const june = yield* ask('Скільки я витратив в Ашані цього місяця?');
            const missing = yield* ask('And the month before?', [june]);

            expect(june.answer).toContain('€17,00');
            expect(june.spendingScope).toMatchObject({ groupBy: 'MERCHANT', filter: 'Ашан', categoryId: null });
            expect(missing).toMatchObject({ sources: [], answer: 'Which month and spending should I look up?' });

            const instrument = yield* seed.instrument({ code: 'XTS', name: 'Test currency', symbol: 'X' });
            const wallet = yield* seed.account({ instrumentId: instrument.id });
            yield* spend(wallet.id, 1, 'Ашан', new Date(2026, 4, 10));

            const unvalued = yield* ask('And the month before?', [june]);

            expect(unvalued.answer).toBe('Missing exchange rates.');
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('uses the question language for localized category names and groups in an English app', () =>
        Effect.gen(function* () {
            const { euroAccount } = yield* seedFinanceSnapshotFixture();
            yield* testDb.update(SettingsEntityTable).set({ language: LanguageEnum.EN });
            const restaurants = yield* seed.category('Restaurants');
            yield* spend(euroAccount.id, 43, 'Bistro', juneAt(8), { categoryId: 12 });
            yield* spend(euroAccount.id, 88, 'Cafe', juneAt(10), { categoryId: restaurants.id });

            for (const phrase of ['на ресторани', 'у ресторанах']) {
                const result = yield* ask(`Скільки я витратив ${phrase} цього місяця?`);

                expect(result.answer).toContain('€43,00');
                expect(result.sources).toMatchObject([
                    { resolvedNames: ['Ресторани та кафе'], spendingScope: { categoryId: 12, groupBy: 'CATEGORY' } }
                ]);
            }

            const grouped = yield* ask('Скільки я витратив цього місяця?');
            const english = yield* ask('How much did I spend on restaurants this month?');

            expect(grouped.answer).toContain('Ресторани та кафе');
            expect(english.answer).toContain('€88.00');
            expect(english.spendingScope).toMatchObject({ categoryId: restaurants.id });
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('clarifies rather than crossing from a localized category to a same-named merchant when the language changes', () =>
        Effect.gen(function* () {
            const { euroAccount } = yield* seedFinanceSnapshotFixture();
            yield* spend(euroAccount.id, 43, 'Bistro', juneAt(8), { categoryId: 12 });
            yield* spend(euroAccount.id, 99, 'Ресторани та кафе', new Date(2026, 4, 10));

            const june = yield* ask('Скільки я витратив на ресторани цього місяця?');
            const may = yield* ask('And the month before?', [june]);

            expect(june.spendingScope).toMatchObject({ categoryId: 12 });
            expect(may).toMatchObject({ sources: [], answer: 'Which month and spending should I look up?' });
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('prefers a SPAR receipt over a substring of Ersparnisse for both German prepositions', () =>
        Effect.gen(function* () {
            const { euroAccount } = yield* seedFinanceSnapshotFixture();
            const title = 'SPAR DANKT 0815 GRAZ 8010 040';
            yield* spend(euroAccount.id, 23, title, juneAt(9));
            yield* spend(euroAccount.id, 81, 'INTERSPAR GRAZ', juneAt(10));
            yield* spend(euroAccount.id, 12, title, new Date(2026, 4, 8));

            const savings = yield* ask('Wie viel habe ich diesen Monat für Ersparnisse ausgegeben?');

            expect(savings.spendingScope).toMatchObject({ categoryId: 18, filter: 'Ersparnisse' });

            for (const preposition of ['bei', 'für']) {
                const june = yield* ask(`Wie viel habe ich diesen Monat ${preposition} Spar ausgegeben?`);
                const may = yield* ask('Und im Monat davor?', [june]);

                expect(june.answer).toContain('€23,00');
                expect(june.spendingScope).toMatchObject({ groupBy: 'MERCHANT', filter: title, categoryId: null });
                expect(may.answer).toContain('€12,00');
                expect(may.spendingScope).toMatchObject({ monthStart: '2026-05-01', groupBy: 'MERCHANT', filter: title });
            }
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('does not substitute savings or INTERSPAR for an absent SPAR receipt', () =>
        Effect.gen(function* () {
            const { euroAccount } = yield* seedFinanceSnapshotFixture();
            const question = 'Wie viel habe ich diesen Monat bei Spar ausgegeben?';
            yield* spend(euroAccount.id, 200, 'Reserve', juneAt(9), { categoryId: 18 });

            const absent = yield* ask(question);
            yield* spend(euroAccount.id, 81, 'INTERSPAR GRAZ', juneAt(10));
            const repeated = yield* ask(question, [absent]);

            expect(absent.answer).toContain('Kein Treffer.');
            expect(repeated.answer).toBe(absent.answer);
            expect(repeated.spendingScope).toBeUndefined();
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('prefers an explicit Travelex receipt over the Travel category stem', () =>
        Effect.gen(function* () {
            const { euroAccount, food } = yield* seedFinanceSnapshotFixture();
            yield* spend(euroAccount.id, 200, 'Train', juneAt(8), { categoryId: 29 });
            yield* spend(euroAccount.id, 19, 'TRAVELEX LONDON 12', juneAt(9), { categoryId: food.id });

            const receipt = yield* ask('How much did I spend at Travelex this month?');
            const travel = yield* ask('How much did I spend at Travel this month?');

            expect(receipt.answer).toContain('€19.00');
            expect(receipt.spendingScope).toMatchObject({ groupBy: 'MERCHANT', filter: 'TRAVELEX LONDON 12' });
            expect(travel.answer).toContain('€200.00');
            expect(travel.spendingScope).toMatchObject({ categoryId: 29, filter: 'Travel' });
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('keeps word-start and inflected category matches ahead of partial merchants', () =>
        Effect.gen(function* () {
            const { euroAccount, food } = yield* seedFinanceSnapshotFixture();
            yield* spend(euroAccount.id, 37, 'Bistro', juneAt(8), { categoryId: 12 });
            yield* spend(euroAccount.id, 90, 'Acme Restaurants', juneAt(9), { categoryId: food.id });
            yield* spend(euroAccount.id, 30, 'Ресторанах Києва', juneAt(10), { categoryId: food.id });

            const english = yield* ask('How much did I spend at restaurants this month?');
            const ukrainian = yield* ask('Скільки я витратив у ресторанах цього місяця?');

            expect(english.answer).toContain('€37.00');
            expect(english.spendingScope).toMatchObject({ categoryId: 12, filter: 'Restaurants & Cafes' });
            expect(ukrainian.answer).toContain('€37,00');
            expect(ukrainian.spendingScope).toMatchObject({ categoryId: 12, filter: 'Ресторани та кафе' });
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('prefers the Restaurants category over a partial merchant match for “at restaurants”', () =>
        Effect.gen(function* () {
            const { euroAccount, food } = yield* seedFinanceSnapshotFixture();
            const restaurants = yield* seed.category('Restaurants');
            yield* spend(euroAccount.id, 270, 'Bistro', juneAt(8), { categoryId: restaurants.id });
            yield* spend(euroAccount.id, 20, 'Acme Restaurants', juneAt(9), { categoryId: food.id });

            const result = yield* ask('How much did I spend at restaurants this month?');

            expect(result.answer).toContain('€270.00');
            expect(result.sources).toMatchObject([
                { resolvedNames: ['Restaurants'], spendingScope: { categoryId: restaurants.id, groupBy: 'CATEGORY' } }
            ]);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('resolves the chat service and reports the chat model as not ready', () =>
        Effect.gen(function* () {
            const service = yield* FinanceChatService;

            const error = yield* service
                .ask({ history: [], question: 'How much did I spend?', today: '2026-06-15', baseCurrency: 'EUR' })
                .pipe(Stream.runCollect, Effect.flip);

            expect(error).toMatchObject({ _tag: 'ChatModelUnavailableError', reason: AiModelUnavailableReasonEnum.MODEL_NOT_READY });
        }).pipe(Effect.provide(TestLayer))
    );
});
