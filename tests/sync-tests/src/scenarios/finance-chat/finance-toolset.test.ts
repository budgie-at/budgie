import {
    FinanceChatEventEnum,
    FinanceChatModel,
    FinanceChatService,
    FinanceChatToolEnum,
    FinanceToolset,
    BUDGIE_LITE_FINANCE_CHAT_PROFILE,
    financeToolsetLayer
} from '@budgie/finance-chat';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Stream from 'effect/Stream';

import { isDefined } from '@rnw-community/shared';

import { FINANCE_NOW, financeToolTestLayer, freezeDateClock, seedFinanceSnapshotFixture } from '../../harness';

import type { FinanceChatModelInterface, FinanceChatRequestInterface } from '@budgie/finance-chat';

const requests: FinanceChatRequestInterface[] = [];
const outputs: string[] = [];

const stubModel: FinanceChatModelInterface = {
    profile: Effect.succeed(BUDGIE_LITE_FINANCE_CHAT_PROFILE),
    respond: (request, executeTool) => {
        requests.push(request);

        return Stream.fromEffectDrain(
            executeTool(FinanceChatToolEnum.SPENDING_SUMMARY, '{"period":"THIS_MONTH"}').pipe(
                Effect.tap(output => Effect.sync(() => outputs.push(output)))
            )
        );
    },
    countTokens: text => Effect.succeed(Math.ceil(text.length / 3))
};

const serviceLayer = FinanceChatService.layer.pipe(Layer.provide([Layer.succeed(FinanceChatModel, stubModel), financeToolsetLayer]));
const toolsetTestLayer = financeToolTestLayer(financeToolsetLayer);

describe('financeToolsetLayer', () => {
    freezeDateClock(FINANCE_NOW);

    it.effect('provides the nine tools under their enum names with closed object schemas', () =>
        Effect.gen(function* () {
            const toolset = yield* FinanceToolset;

            expect(toolset.map(({ name }) => name)).toEqual(Object.values(FinanceChatToolEnum));
        }).pipe(Effect.provide(toolsetTestLayer))
    );

    it.effect('rejects unsupported largest purchase filters without changing title search decoding', () =>
        Effect.gen(function* () {
            const toolset = yield* FinanceToolset;
            const transactions = toolset.find(tool => tool.name === FinanceChatToolEnum.FIND_TRANSACTIONS);

            if (!isDefined(transactions)) {
                return yield* Effect.die('Expected FIND_TRANSACTIONS in the finance toolset');
            }

            yield* seedFinanceSnapshotFixture();
            const period = 'THIS_MONTH';

            for (const filters of [
                { period, category: 'Groceries' },
                { period: { from: '2026-06-01', to: '2026-06-15', account: 'Cash' } }
            ]) {
                const rejected = yield* Effect.flip(transactions.run({ largest: true, ...filters }));

                expect(rejected).toHaveProperty('_tag', 'SchemaError');
            }

            const matches = yield* transactions.run({ query: 'Market', period, extra: true });

            expect(matches.rows).toHaveLength(1);
        }).pipe(Effect.provide(toolsetTestLayer))
    );

    it.effect('hands the model nine closed tool specs and runs a real tool through the chat service', () =>
        Effect.gen(function* () {
            requests.length = 0;
            outputs.length = 0;
            yield* seedFinanceSnapshotFixture();
            const service = yield* FinanceChatService;

            const events = yield* Stream.runCollect(
                service.ask({
                    history: [],
                    question: 'What is my spending total for the current month?',
                    today: '2026-06-15',
                    baseCurrency: 'EUR'
                })
            );
            const [request] = requests;

            expect(request.tools.map(({ name }) => name)).toEqual(Object.values(FinanceChatToolEnum));
            request.tools.forEach(({ parameters }) => {
                expect(parameters).toMatchObject({ type: 'object', additionalProperties: false });
            });
            expect(outputs).toEqual([]);
            const final = events.at(-1);

            expect(final?.type === FinanceChatEventEnum.ANSWER_DONE ? final.text : null).toContain('€170.00');
            expect(final).toMatchObject({
                type: FinanceChatEventEnum.ANSWER_DONE,
                sources: [{ tool: FinanceChatToolEnum.SPENDING_SUMMARY }]
            });
        }).pipe(Effect.provide(financeToolTestLayer(serviceLayer)))
    );
});
