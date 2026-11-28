import { financeToolsetLayer } from '@app/finance-chat/layer/finance-toolset.layer';
import {
    FinanceChatEventEnum,
    FinanceChatModel,
    FinanceChatService,
    FinanceChatToolEnum,
    FinanceToolset,
    QWEN_1_7B_FINANCE_CHAT_PROFILE
} from '@budgie/ai';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Stream from 'effect/Stream';

import { FINANCE_NOW, freezeDateClock, seedFinanceSnapshotFixture, TestLayer } from '../../harness';

import type { FinanceChatModelInterface, FinanceChatRequestInterface } from '@budgie/ai';

const requests: FinanceChatRequestInterface[] = [];
const outputs: string[] = [];

const stubModel: FinanceChatModelInterface = {
    profile: Effect.succeed(QWEN_1_7B_FINANCE_CHAT_PROFILE),
    respond: (request, executeTool) => {
        requests.push(request);

        return Stream.fromEffectDrain(
            executeTool(FinanceChatToolEnum.SPENDING_SUMMARY, '{"period":"THIS_MONTH"}').pipe(
                Effect.tap(output => Effect.sync(() => outputs.push(output)))
            )
        ).pipe(Stream.concat(Stream.make({ type: FinanceChatEventEnum.ANSWER_DONE as const, text: 'You spent €170.00.' })));
    },
    countTokens: text => Effect.succeed(Math.ceil(text.length / 3))
};

const serviceLayer = FinanceChatService.layer.pipe(Layer.provide([Layer.succeed(FinanceChatModel, stubModel), financeToolsetLayer]));
const toolsetTestLayer = Layer.merge(financeToolsetLayer, TestLayer);

describe('financeToolsetLayer', () => {
    freezeDateClock(FINANCE_NOW);

    it.effect('provides the seven tools under their enum names with closed object schemas', () =>
        Effect.gen(function* () {
            const toolset = yield* FinanceToolset;

            expect(toolset.map(({ name }) => name)).toEqual(Object.values(FinanceChatToolEnum));
        }).pipe(Effect.provide(toolsetTestLayer))
    );

    it.effect('hands the model seven closed tool specs and runs a real tool through the chat service', () =>
        Effect.gen(function* () {
            requests.length = 0;
            outputs.length = 0;
            yield* seedFinanceSnapshotFixture();
            const service = yield* FinanceChatService;

            const events = yield* Stream.runCollect(
                service.ask({ history: [], question: 'How much did I spend this month?', today: '2026-06-15', baseCurrency: 'EUR' })
            );
            const [request] = requests;

            expect(request.tools.map(({ name }) => name)).toEqual(Object.values(FinanceChatToolEnum));
            request.tools.forEach(({ parameters }) => {
                expect(parameters).toMatchObject({ type: 'object', additionalProperties: false });
            });
            expect(outputs[0]).toContain('€170.00');
            expect(events.at(-1)).toMatchObject({
                type: FinanceChatEventEnum.ANSWER_DONE,
                sources: [{ tool: FinanceChatToolEnum.SPENDING_SUMMARY }]
            });
        }).pipe(Effect.provide(Layer.merge(serviceLayer, TestLayer)))
    );
});
