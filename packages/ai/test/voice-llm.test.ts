import { CurrencyEnum } from '@budgie/contracts';
import { expect, layer } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { ChatInvoker } from '../src/chat/service/chat-invoker.service';
import { VoiceLlmService } from '../src/voice/service/voice-llm.service';

import { TestDbLayer } from './test-context';

const extractWith = (response: string, text: string) =>
    Effect.flatMap(VoiceLlmService, voiceLlmService => voiceLlmService.extractTransactions(text)).pipe(
        Effect.provide(
            VoiceLlmService.layer.pipe(
                Layer.provide(Layer.succeed(ChatInvoker, { isReady: Effect.succeed(true), generate: () => Effect.succeed(response) }))
            )
        )
    );

layer(TestDbLayer)('VoiceLlmService', it => {
    it.effect('keeps one item for a phrase without separators and takes its currency from the spoken words', () =>
        Effect.gen(function* () {
            const result = yield* extractWith(
                '[{"description":"coffee","amount":4.5},{"description":"fifty","amount":4.5,"currency":null}]',
                'Coffee four euros fifty'
            );

            expect(result).toEqual([{ description: 'coffee', amount: 4.5, currency: CurrencyEnum.EUR }]);
        })
    );

    it.effect('reads the items behind the role prefix the grammar makes the model write', () =>
        Effect.gen(function* () {
            const result = yield* extractWith(
                'assistant\n\n[{"amount":4.5,"currency":"EUR","description":"coffee"}]',
                'coffee four euros fifty'
            );

            expect(result).toEqual([{ description: 'coffee', amount: 4.5, currency: CurrencyEnum.EUR }]);
        })
    );

    it.effect('drops an item without a positive amount', () =>
        Effect.gen(function* () {
            expect(yield* extractWith('[{"amount":0,"currency":null,"description":"shop"}]', 'went to the shop two times today')).toEqual(
                []
            );
        })
    );

    it.effect('keeps every item and its own currency when the phrase lists several', () =>
        Effect.gen(function* () {
            const result = yield* extractWith(
                '[{"description":"coffee","amount":50,"currency":null},{"description":"taxi","amount":120,"currency":"UAH"}]',
                'coffee fifty and taxi hundred twenty hryvnias'
            );

            expect(result).toEqual([
                { description: 'coffee', amount: 50, currency: null },
                { description: 'taxi', amount: 120, currency: CurrencyEnum.UAH }
            ]);
        })
    );

    it.effect('keeps two items with the same amount when their descriptions are real words', () =>
        Effect.gen(function* () {
            const result = yield* extractWith(
                '[{"description":"coffee","amount":5,"currency":"EUR"},{"description":"muffin","amount":5,"currency":"USD"}]',
                'coffee five euros muffin five dollars'
            );

            expect(result).toEqual([
                { description: 'coffee', amount: 5, currency: CurrencyEnum.EUR },
                { description: 'muffin', amount: 5, currency: CurrencyEnum.USD }
            ]);
        })
    );

    it.effect('keeps both items when one phrase without separators lists two different amounts', () =>
        Effect.gen(function* () {
            const result = yield* extractWith(
                '[{"description":"coffee","amount":50,"currency":"EUR"},{"description":"taxi","amount":20,"currency":"EUR"}]',
                'coffee fifty euros taxi twenty euros'
            );

            expect(result).toEqual([
                { description: 'coffee', amount: 50, currency: CurrencyEnum.EUR },
                { description: 'taxi', amount: 20, currency: CurrencyEnum.EUR }
            ]);
        })
    );

    it.effect('does not spread one spoken currency over several items when the phrase has no separators', () =>
        Effect.gen(function* () {
            const result = yield* extractWith(
                '[{"description":"coffee","amount":50,"currency":null},{"description":"taxi","amount":20,"currency":null}]',
                'coffee fifty euros taxi twenty dollars'
            );

            expect(result).toEqual([
                { description: 'coffee', amount: 50, currency: null },
                { description: 'taxi', amount: 20, currency: null }
            ]);
        })
    );
});
