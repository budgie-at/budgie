import { FinanceChatEventEnum, FinanceChatService, FinanceChatToolEnum, financeToolsetLayer } from '@budgie/finance-chat';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Stream from 'effect/Stream';

import { isDefined, isNotEmptyString } from '@rnw-community/shared';

import {
    FINANCE_NOW,
    financeToolTestLayer,
    freezeDateClock,
    makeLlamaServerFinanceChatModel,
    seedFinanceSnapshotFixture
} from '../../harness';

interface GoldenQuestionInterface {
    readonly question: string;
    readonly expectedTools: readonly FinanceChatToolEnum[];
}

const GOLDEN_QUESTIONS: readonly GoldenQuestionInterface[] = [
    { question: 'What is my spending total for the current month?', expectedTools: [FinanceChatToolEnum.SPENDING_SUMMARY] },
    { question: 'Show my food spending for the previous month.', expectedTools: [FinanceChatToolEnum.SPENDING_SUMMARY] },
    { question: 'Where does my money go?', expectedTools: [FinanceChatToolEnum.SPENDING_SUMMARY] },
    { question: 'How much did I earn this year?', expectedTools: [FinanceChatToolEnum.SPENDING_SUMMARY] },
    { question: 'Compare this month with last month.', expectedTools: [FinanceChatToolEnum.COMPARE_PERIODS] },
    { question: 'Did I spend more this month than last month?', expectedTools: [FinanceChatToolEnum.COMPARE_PERIODS] },
    { question: 'Find my Netflix payments.', expectedTools: [FinanceChatToolEnum.FIND_TRANSACTIONS] },
    { question: 'When did I last pay at Starbucks?', expectedTools: [FinanceChatToolEnum.FIND_TRANSACTIONS] },
    { question: 'Is my overall budget still on track?', expectedTools: [FinanceChatToolEnum.BUDGET_STATUS] },
    { question: 'Яка сума залишилася в моєму бюджеті?', expectedTools: [FinanceChatToolEnum.BUDGET_STATUS] },
    { question: 'Wie viel ist in meinem Budget noch übrig?', expectedTools: [FinanceChatToolEnum.BUDGET_STATUS] },
    { question: 'How has my spending changed over the last six months?', expectedTools: [FinanceChatToolEnum.SPENDING_TREND] },
    { question: 'Can I afford a €1,500 holiday?', expectedTools: [FinanceChatToolEnum.MONEY_CHECK] },
    { question: 'How long to save €10,000 at €250 per month?', expectedTools: [FinanceChatToolEnum.SAVINGS_PLAN] },
    { question: 'Which bills are due soon?', expectedTools: [FinanceChatToolEnum.RECURRING_CHARGES] },
    { question: 'Will my spending exceed my budget this month?', expectedTools: [FinanceChatToolEnum.BUDGET_STATUS] },
    { question: 'How much can I spend per day?', expectedTools: [FinanceChatToolEnum.BUDGET_STATUS] },
    { question: 'What subscriptions do I have?', expectedTools: [FinanceChatToolEnum.RECURRING_CHARGES] },
    { question: 'How much do my recurring bills cost per month?', expectedTools: [FinanceChatToolEnum.RECURRING_CHARGES] },
    { question: 'What is the balance of my accounts?', expectedTools: [FinanceChatToolEnum.ACCOUNT_BALANCES] },
    {
        question: 'How long will my money last?',
        expectedTools: [FinanceChatToolEnum.MONEY_CHECK]
    },
    {
        question: 'How much do I have in crypto?',
        expectedTools: [FinanceChatToolEnum.ACCOUNT_BALANCES, FinanceChatToolEnum.MONEY_CHECK]
    },
    { question: 'What is my net worth?', expectedTools: [FinanceChatToolEnum.MONEY_CHECK, FinanceChatToolEnum.ACCOUNT_BALANCES] }
];

const evalUrl = isNotEmptyString(process.env['FINANCE_CHAT_EVAL_URL']) ? process.env['FINANCE_CHAT_EVAL_URL'] : null;
const TEST_TIMEOUT_MS = 240_000;

describe.skipIf(!isDefined(evalUrl))('Qwen3.5 2B finance tool selection (llama-server)', () => {
    freezeDateClock(FINANCE_NOW);

    for (const golden of GOLDEN_QUESTIONS) {
        it.effect(
            golden.question,
            () =>
                Effect.gen(function* () {
                    yield* seedFinanceSnapshotFixture();
                    const service = yield* FinanceChatService;

                    const events = yield* Stream.runCollect(
                        service.ask({ history: [], question: golden.question, today: '2026-06-15', baseCurrency: 'EUR' })
                    );
                    const startedTools = events.flatMap(event => (event.type === FinanceChatEventEnum.TOOL_STARTED ? [event.tool] : []));

                    expect(golden.expectedTools).toContain(startedTools[0]);
                }).pipe(
                    Effect.provide(
                        financeToolTestLayer(
                            FinanceChatService.layer.pipe(
                                Layer.provide([makeLlamaServerFinanceChatModel(evalUrl ?? ''), financeToolsetLayer])
                            )
                        )
                    )
                ),
            TEST_TIMEOUT_MS
        );
    }
});
