import { AiModelUnavailableReasonEnum } from '@budgie/contracts';
import { FinanceChatEventEnum, FinanceChatService, FinanceChatToolEnum } from '@budgie/finance-chat';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Stream from 'effect/Stream';

import { FINANCE_NOW, freezeDateClock, seedFinanceSnapshotFixture, TestLayer } from '../../harness';

describe('finance chat runtime registration', () => {
    freezeDateClock(FINANCE_NOW);

    it.effect('answers the budget starter with live tool data when the model is unavailable', () =>
        Effect.gen(function* () {
            yield* seedFinanceSnapshotFixture();
            const service = yield* FinanceChatService;
            const events = yield* service.ask({ history: [], question: 'Am I on budget?', today: '2026-06-15', baseCurrency: 'EUR' }).pipe(Stream.runCollect);
            const text = 'You’re within budget so far, but it’s too early for a forecast. You’ve spent €170.00 of €1,000.00. After upcoming bills and reserves, the balance is €818.00.';

            expect(events).toMatchObject([
                { type: FinanceChatEventEnum.TOOL_STARTED, tool: FinanceChatToolEnum.BUDGET_STATUS },
                { type: FinanceChatEventEnum.TEXT_SNAPSHOT, text },
                { type: FinanceChatEventEnum.ANSWER_DONE, text, sources: [{ resolvedNames: ['Test budget'], tool: FinanceChatToolEnum.BUDGET_STATUS }] }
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
