import { expect, layer } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Stream from 'effect/Stream';

import { QWEN_1_7B_FINANCE_CHAT_PROFILE } from '../src/finance-chat/constant/finance-chat-profile.constant';
import { FinanceChatRoleEnum } from '../src/finance-chat/enum/finance-chat-role.enum';
import { FinanceChatToolEnum } from '../src/finance-chat/enum/finance-chat-tool.enum';

import { answerDone, ASK_INPUT, makeScriptedModel, makeSource, makeTurn, runAsk, withProfile } from './harness/finance-chat-harness';
import { TestDbLayer } from './test-context';

import type { FinanceChatAskInterface } from '../src/finance-chat/interface/finance-chat-ask.interface';
import type { FinanceChatProfileInterface } from '../src/finance-chat/interface/finance-chat-profile.interface';
import type { FinanceChatTurnInterface } from '../src/finance-chat/interface/finance-chat-turn.interface';

const historySentToModel = (input: FinanceChatAskInterface, profile: FinanceChatProfileInterface = QWEN_1_7B_FINANCE_CHAT_PROFILE) =>
    Effect.gen(function* () {
        const scripted = makeScriptedModel(() => Stream.make(answerDone('ok')), profile);

        yield* runAsk(scripted, [], input);

        return scripted.requests.flatMap(request => request.history);
    });

const askedQuestions = (input: FinanceChatAskInterface, profile: FinanceChatProfileInterface) =>
    historySentToModel(input, profile).pipe(
        Effect.map(history => history.filter(message => message.role === FinanceChatRoleEnum.USER).map(message => message.content))
    );

const bulkyTurns: readonly FinanceChatTurnInterface[] = [1, 2, 3].map(index => makeTurn(index, [], 'x'.repeat(297)));

layer(TestDbLayer)('FinanceChatService history', it => {
    it.effect('sends turns oldest first and appends a one-line tool footer to assistant turns that used tools', () =>
        Effect.gen(function* () {
            const history = yield* historySentToModel({
                ...ASK_INPUT,
                history: [
                    makeTurn(1, [makeSource(FinanceChatToolEnum.SPENDING_SUMMARY, '2025-10', ['Food'])]),
                    makeTurn(2, [
                        makeSource(FinanceChatToolEnum.RECURRING_CHARGES, null, []),
                        makeSource(FinanceChatToolEnum.ACCOUNT_BALANCES, null, ['Cash', 'Card'])
                    ]),
                    makeTurn(3)
                ]
            });

            expect(history).toEqual([
                { role: FinanceChatRoleEnum.USER, content: 'q1' },
                { role: FinanceChatRoleEnum.ASSISTANT, content: 'a1\n[SPENDING_SUMMARY period=2025-10 filter=Food]' },
                { role: FinanceChatRoleEnum.USER, content: 'q2' },
                { role: FinanceChatRoleEnum.ASSISTANT, content: 'a2\n[RECURRING_CHARGES] [ACCOUNT_BALANCES filter=Cash,Card]' },
                { role: FinanceChatRoleEnum.USER, content: 'q3' },
                { role: FinanceChatRoleEnum.ASSISTANT, content: 'a3' }
            ]);
        })
    );

    it.effect('sends no history for a new chat', () =>
        Effect.gen(function* () {
            expect(yield* historySentToModel(ASK_INPUT)).toEqual([]);
        })
    );

    it.effect('keeps only the newest turns allowed by the profile', () =>
        Effect.gen(function* () {
            const questions = yield* askedQuestions(
                { ...ASK_INPUT, history: [1, 2, 3].map(index => makeTurn(index)) },
                withProfile({ historyMaxTurns: 2 })
            );

            expect(questions).toEqual(['q2', 'q3']);
        })
    );

    it.effect('drops the oldest turns until the history fits the token budget', () =>
        Effect.gen(function* () {
            const questions = yield* askedQuestions({ ...ASK_INPUT, history: bulkyTurns }, withProfile({ historyTokens: 250 }));

            expect(questions).toEqual(['q2', 'q3']);
        })
    );

    it.effect('sends no history when even the newest turn exceeds the token budget', () =>
        Effect.gen(function* () {
            const history = yield* historySentToModel({ ...ASK_INPUT, history: bulkyTurns }, withProfile({ historyTokens: 50 }));

            expect(history).toEqual([]);
        })
    );
});
