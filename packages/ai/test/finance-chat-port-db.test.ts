import { Db } from '@budgie/contracts';
import { expect, layer } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Stream from 'effect/Stream';

import { QWEN_1_7B_FINANCE_CHAT_PROFILE } from '../src/finance-chat/constant/finance-chat-profile.constant';
import { FinanceChatEventEnum } from '../src/finance-chat/enum/finance-chat-event.enum';
import { FinanceChatModel } from '../src/finance-chat/service/finance-chat-model.service';
import { FinanceChatService } from '../src/finance-chat/service/finance-chat.service';
import { FinanceToolset } from '../src/finance-chat/service/finance-toolset.service';
import { FinanceToolArgumentsError } from '../src/index';

import { answerDone, ASK_INPUT, makeTurn } from './harness/finance-chat-harness';
import { TestDbLayer } from './test-context';

const dbBackedModelLayer = Layer.succeed(FinanceChatModel, {
    profile: Effect.map(Db, () => QWEN_1_7B_FINANCE_CHAT_PROFILE),
    respond: () => Stream.make(answerDone('ok')),
    countTokens: text => Effect.map(Db, () => text.length)
});

const serviceLayer = FinanceChatService.layer.pipe(Layer.provide([dbBackedModelLayer, Layer.succeed(FinanceToolset, [])]));

layer(TestDbLayer)('FinanceChatModel port with Db', it => {
    it.effect('lets the model read Db for its profile and token counts', () =>
        Effect.gen(function* () {
            const service = yield* FinanceChatService;
            const events = yield* Stream.runCollect(service.ask({ ...ASK_INPUT, history: [makeTurn(1)] }));

            expect(events).toEqual([{ type: FinanceChatEventEnum.ANSWER_DONE, text: 'ok', sources: [] }]);
        }).pipe(Effect.provide(serviceLayer))
    );

    it.effect('exports FinanceToolArgumentsError for adapters', () =>
        Effect.sync(() => {
            expect(FinanceToolArgumentsError.make({ tool: null })._tag).toBe('FinanceToolArgumentsError');
        })
    );
});
