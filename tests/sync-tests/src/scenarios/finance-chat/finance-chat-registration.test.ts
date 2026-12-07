import { AiModelUnavailableReasonEnum } from '@budgie/contracts';
import { FinanceChatService } from '@budgie/finance-chat';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Stream from 'effect/Stream';

import { TestLayer } from '../../harness';

describe('finance chat runtime registration', () => {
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
