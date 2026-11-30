import {
    ChatModelUnavailableError,
    ChatModelUnavailableReasonEnum,
    ChatTimeoutError,
    ChatTimeoutScopeEnum,
    FinanceChatEventEnum,
    FinanceChatFallbackReasonEnum,
    FinanceChatService,
    FinanceChatToolEnum,
    UnsupportedLanguageError
} from '@budgie/ai';
import { AiLanguageModelEnum, InstrumentRepository, SettingsRepository } from '@budgie/contracts';
import { describe, expect, it } from '@effect/vitest';
import * as Duration from 'effect/Duration';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Stream from 'effect/Stream';
import * as TestClock from 'effect/testing/TestClock';
import { beforeEach, vi } from 'vitest';

import { appAtomRegistry } from '../src/@generic/constant/app-atom-registry.constant';
import {
    financeChatLiveTextAtom,
    financeChatLiveToolAtom,
    financeChatMessagesAtom,
    financeChatPhaseAtom
} from '../src/finance-chat/constant/finance-chat-atoms.constant';
import { FinanceChatFailureEnum } from '../src/finance-chat/enum/finance-chat-failure.enum';
import { FinanceChatMessageKindEnum } from '../src/finance-chat/enum/finance-chat-message-kind.enum';
import { FinanceChatPhaseEnum } from '../src/finance-chat/enum/finance-chat-phase.enum';
import { FinanceChatConversationService } from '../src/finance-chat/service/finance-chat-conversation.service';
import { FinanceChatSessionService } from '../src/finance-chat/service/finance-chat-session.service';
import { DEFAULT_SETTINGS } from '../src/settings/constants/default-settings.constant';

import { inertDbLayer } from './fixture/inert-db-layer';

import type { FinanceChatEvent } from '@budgie/ai';
import type { SettingsEntityInterface } from '@budgie/contracts';

vi.mock('react-native', () => import('./fixture/react-native-module'));

vi.mock('expo-constants', () => import('./fixture/expo-constants-module'));

vi.mock('../src/finance-chat/service/finance-chat-session.service', async () => ({
    FinanceChatSessionService: (await import('./fixture/mock-modules')).tagModule('Session')
}));

vi.mock('../src/finance-chat/layer/finance-chat.layer', async () => ({
    financeChatLayer: (await import('effect/Layer')).empty
}));

const SETTINGS = { ...DEFAULT_SETTINGS, defaultInstrumentId: null };

const SNAPSHOT: FinanceChatEvent = { type: FinanceChatEventEnum.TEXT_SNAPSHOT, text: 'You spent' };
const TOOL: FinanceChatEvent = { type: FinanceChatEventEnum.TOOL_STARTED, tool: FinanceChatToolEnum.SPENDING_SUMMARY };
const DONE: FinanceChatEvent = { type: FinanceChatEventEnum.ANSWER_DONE, text: 'You spent 120.', sources: [] };
const FALLBACK: FinanceChatEvent = {
    type: FinanceChatEventEnum.ANSWER_FALLBACK,
    reason: FinanceChatFallbackReasonEnum.INVALID_TOOL_ARGUMENTS
};

const settle = Effect.forEach(Array.from({ length: 20 }), () => Effect.yieldNow, { discard: true });

const testLayer = (
    ask: () => Stream.Stream<FinanceChatEvent, ChatTimeoutError | UnsupportedLanguageError | ChatModelUnavailableError>,
    updates: unknown[] = [],
    updateDelay: Duration.Duration = Duration.zero
) => {
    const state: { settings: SettingsEntityInterface } = { settings: SETTINGS };

    return Layer.effect(FinanceChatConversationService, FinanceChatConversationService.make).pipe(
        Layer.provide(
            Layer.mergeAll(
                Layer.mock(FinanceChatService)({ ask }),
                Layer.mock(SettingsRepository)({
                    getSettings: () => Effect.sync(() => state.settings),
                    update: input =>
                        Effect.sleep(updateDelay).pipe(
                            Effect.andThen(
                                Effect.sync(() => {
                                    updates.push(input);
                                    state.settings = { ...state.settings, ...input };

                                    return state.settings;
                                })
                            )
                        )
                }),
                Layer.mock(InstrumentRepository)({ findById: () => Effect.undefined }),
                Layer.mock(FinanceChatSessionService)({ open: () => Effect.void })
            )
        ),
        Layer.provideMerge(inertDbLayer)
    );
};

const messages = () => appAtomRegistry.get(financeChatMessagesAtom);

const timeoutThenAnswer = () => {
    const calls = { count: 0 };

    return () => {
        calls.count += 1;

        return calls.count === 1
            ? Stream.fail(ChatTimeoutError.make({ scope: ChatTimeoutScopeEnum.QUESTION }))
            : Stream.fromIterable([DONE]);
    };
};

const answerTimeoutThenAnswer = () => {
    const calls = { count: 0 };

    return () => {
        calls.count += 1;

        return calls.count === 2
            ? Stream.fail(ChatTimeoutError.make({ scope: ChatTimeoutScopeEnum.QUESTION }))
            : Stream.fromIterable([DONE]);
    };
};

describe('FinanceChatConversationService', () => {
    beforeEach(() => {
        appAtomRegistry.set(financeChatMessagesAtom, []);
        appAtomRegistry.set(financeChatPhaseAtom, FinanceChatPhaseEnum.IDLE);
        appAtomRegistry.set(financeChatLiveToolAtom, null);
        appAtomRegistry.set(financeChatLiveTextAtom, '');
    });

    it.effect('answers a question, keeps the sources and clears the live state', () =>
        Effect.gen(function* () {
            const service = yield* FinanceChatConversationService;

            yield* service.ask('How much did I spend?');
            yield* settle;

            expect(messages()).toMatchObject([
                { kind: FinanceChatMessageKindEnum.USER, text: 'How much did I spend?' },
                { kind: FinanceChatMessageKindEnum.ASSISTANT, text: 'You spent 120.', sources: [] }
            ]);
            expect(appAtomRegistry.get(financeChatPhaseAtom)).toBe(FinanceChatPhaseEnum.IDLE);
            expect(appAtomRegistry.get(financeChatLiveToolAtom)).toBeNull();
            expect(appAtomRegistry.get(financeChatLiveTextAtom)).toBe('');
        }).pipe(Effect.provide(testLayer(() => Stream.fromIterable([SNAPSHOT, TOOL, DONE]))))
    );

    it.effect('marks the model notice as seen after the first answer', () => {
        const updates: unknown[] = [];

        return Effect.gen(function* () {
            const service = yield* FinanceChatConversationService;

            yield* service.ask('Hi');
            yield* settle;

            expect(updates).toEqual([{ isFinanceChatModelNoticeDismissed: true }]);
        }).pipe(Effect.provide(testLayer(() => Stream.fromIterable([DONE]), updates)));
    });

    it.effect('shows the running tool, discards it on stop and offers a retry', () =>
        Effect.gen(function* () {
            const service = yield* FinanceChatConversationService;

            yield* service.ask('How much did I spend?');
            yield* settle;

            expect(appAtomRegistry.get(financeChatLiveToolAtom)).toBe(FinanceChatToolEnum.SPENDING_SUMMARY);
            expect(appAtomRegistry.get(financeChatPhaseAtom)).toBe(FinanceChatPhaseEnum.ANSWERING);

            yield* service.stop();

            expect(messages()).toMatchObject([
                { kind: FinanceChatMessageKindEnum.USER },
                { kind: FinanceChatMessageKindEnum.ERROR, failure: FinanceChatFailureEnum.STOPPED, question: 'How much did I spend?' }
            ]);
            expect(appAtomRegistry.get(financeChatPhaseAtom)).toBe(FinanceChatPhaseEnum.IDLE);
            expect(appAtomRegistry.get(financeChatLiveToolAtom)).toBeNull();
        }).pipe(Effect.provide(testLayer(() => Stream.concat(Stream.fromIterable([TOOL]), Stream.never))))
    );

    it.effect('adds a fallback row without sources', () =>
        Effect.gen(function* () {
            const service = yield* FinanceChatConversationService;

            yield* service.ask('Hm?');
            yield* settle;

            expect(messages()).toMatchObject([{ kind: FinanceChatMessageKindEnum.USER }, { kind: FinanceChatMessageKindEnum.FALLBACK }]);
        }).pipe(Effect.provide(testLayer(() => Stream.fromIterable([FALLBACK]))))
    );

    it.effect('turns a typed failure into an error row and retries the same question', () => {
        const ask = timeoutThenAnswer();

        return Effect.gen(function* () {
            const service = yield* FinanceChatConversationService;

            yield* service.ask('Slow one');
            yield* settle;

            expect(messages()).toMatchObject([
                { kind: FinanceChatMessageKindEnum.USER, text: 'Slow one' },
                { kind: FinanceChatMessageKindEnum.ERROR, failure: FinanceChatFailureEnum.TIMEOUT, question: 'Slow one' }
            ]);

            yield* service.retry();
            yield* settle;

            expect(messages()).toMatchObject([
                { kind: FinanceChatMessageKindEnum.USER, text: 'Slow one' },
                { kind: FinanceChatMessageKindEnum.ASSISTANT, text: 'You spent 120.' }
            ]);
            expect(messages()).toHaveLength(2);
        }).pipe(Effect.provide(testLayer(ask)));
    });

    it.effect('maps an unavailable model to an error row', () =>
        Effect.gen(function* () {
            const service = yield* FinanceChatConversationService;

            yield* service.ask('Hello');
            yield* settle;

            expect(messages()).toMatchObject([
                { kind: FinanceChatMessageKindEnum.USER },
                { kind: FinanceChatMessageKindEnum.ERROR, failure: FinanceChatFailureEnum.MODEL_UNAVAILABLE }
            ]);
        }).pipe(
            Effect.provide(
                testLayer(() => Stream.fail(ChatModelUnavailableError.make({ reason: ChatModelUnavailableReasonEnum.MODEL_NOT_READY })))
            )
        )
    );

    it.effect('switches to Budgie Lite and asks the unsupported question again', () => {
        const updates: unknown[] = [];
        const calls = { count: 0 };
        const ask = () => {
            calls.count += 1;

            return calls.count === 1 ? Stream.fail(UnsupportedLanguageError.make({ language: 'pl' })) : Stream.fromIterable([DONE]);
        };

        return Effect.gen(function* () {
            const service = yield* FinanceChatConversationService;

            yield* service.ask('Ile wydałem?');
            yield* settle;

            expect(messages()).toMatchObject([
                { kind: FinanceChatMessageKindEnum.USER },
                { kind: FinanceChatMessageKindEnum.UNSUPPORTED_LANGUAGE, question: 'Ile wydałem?', model: AiLanguageModelEnum.QWEN_1_7B }
            ]);

            yield* service.switchModelAndRetry(AiLanguageModelEnum.QWEN_1_7B);
            yield* settle;

            expect(updates).toContainEqual({ aiLanguageModel: AiLanguageModelEnum.QWEN_1_7B });
            expect(messages()).toMatchObject([{ kind: FinanceChatMessageKindEnum.USER }, { kind: FinanceChatMessageKindEnum.ASSISTANT }]);
        }).pipe(Effect.provide(testLayer(ask, updates)));
    });

    it.effect('discards provisional text on stop and adds a stopped row', () =>
        Effect.gen(function* () {
            const service = yield* FinanceChatConversationService;

            yield* service.ask('Q');
            yield* settle;

            expect(appAtomRegistry.get(financeChatLiveTextAtom)).toBe('You spent');

            yield* service.stop();

            expect(messages()).toMatchObject([
                { kind: FinanceChatMessageKindEnum.USER },
                { kind: FinanceChatMessageKindEnum.ERROR, failure: FinanceChatFailureEnum.STOPPED }
            ]);
            expect(appAtomRegistry.get(financeChatLiveTextAtom)).toBe('');
            expect(appAtomRegistry.get(financeChatPhaseAtom)).toBe(FinanceChatPhaseEnum.IDLE);
        }).pipe(Effect.provide(testLayer(() => Stream.concat(Stream.fromIterable([SNAPSHOT]), Stream.never))))
    );

    it.effect('keeps an earlier error row when a new question is asked', () => {
        const ask = timeoutThenAnswer();

        return Effect.gen(function* () {
            const service = yield* FinanceChatConversationService;

            yield* service.ask('First');
            yield* settle;
            yield* service.ask('Second');
            yield* settle;

            expect(messages()).toMatchObject([
                { kind: FinanceChatMessageKindEnum.USER, text: 'First' },
                { kind: FinanceChatMessageKindEnum.ERROR, failure: FinanceChatFailureEnum.TIMEOUT, question: 'First' },
                { kind: FinanceChatMessageKindEnum.USER, text: 'Second' },
                { kind: FinanceChatMessageKindEnum.ASSISTANT }
            ]);
        }).pipe(Effect.provide(testLayer(ask)));
    });

    it.effect('clears all four atoms on reset while answering', () =>
        Effect.gen(function* () {
            const service = yield* FinanceChatConversationService;

            yield* service.ask('One');
            yield* settle;

            expect(appAtomRegistry.get(financeChatPhaseAtom)).toBe(FinanceChatPhaseEnum.ANSWERING);
            expect(appAtomRegistry.get(financeChatLiveToolAtom)).toBe(FinanceChatToolEnum.SPENDING_SUMMARY);

            appAtomRegistry.set(financeChatLiveTextAtom, 'partial');
            yield* service.reset;

            expect(messages()).toEqual([]);
            expect(appAtomRegistry.get(financeChatPhaseAtom)).toBe(FinanceChatPhaseEnum.IDLE);
            expect(appAtomRegistry.get(financeChatLiveToolAtom)).toBeNull();
            expect(appAtomRegistry.get(financeChatLiveTextAtom)).toBe('');
        }).pipe(Effect.provide(testLayer(() => Stream.concat(Stream.fromIterable([TOOL]), Stream.never))))
    );

    it.effect('keeps the session after a short background and clears it after thirty minutes', () =>
        Effect.gen(function* () {
            const service = yield* FinanceChatConversationService;

            yield* service.ask('Keep me');
            yield* settle;

            yield* service.markBackgrounded();
            yield* TestClock.adjust(Duration.minutes(29));
            yield* service.resumeFromBackground();

            expect(messages()).toHaveLength(2);

            yield* service.markBackgrounded();
            yield* TestClock.adjust(Duration.minutes(31));
            yield* service.resumeFromBackground();

            expect(messages()).toEqual([]);
        }).pipe(Effect.provide(testLayer(() => Stream.fromIterable([DONE]))))
    );

    it.effect('stops an answer when the app goes to the background and offers a retry', () =>
        Effect.gen(function* () {
            const service = yield* FinanceChatConversationService;

            yield* service.ask('Long one');
            yield* settle;
            yield* service.markBackgrounded();

            expect(messages()).toMatchObject([
                { kind: FinanceChatMessageKindEnum.USER, text: 'Long one' },
                { kind: FinanceChatMessageKindEnum.ERROR, failure: FinanceChatFailureEnum.INTERRUPTED, question: 'Long one' }
            ]);
            expect(appAtomRegistry.get(financeChatPhaseAtom)).toBe(FinanceChatPhaseEnum.IDLE);
        }).pipe(Effect.provide(testLayer(() => Stream.concat(Stream.fromIterable([TOOL]), Stream.never))))
    );

    it.effect('does not add an interrupted row when backgrounded after the answer arrived', () =>
        Effect.gen(function* () {
            const service = yield* FinanceChatConversationService;

            yield* service.ask('Quick one');
            yield* settle;

            expect(appAtomRegistry.get(financeChatPhaseAtom)).toBe(FinanceChatPhaseEnum.ANSWERING);

            yield* service.markBackgrounded();

            expect(messages()).toMatchObject([
                { kind: FinanceChatMessageKindEnum.USER, text: 'Quick one' },
                { kind: FinanceChatMessageKindEnum.ASSISTANT, text: 'You spent 120.' }
            ]);
            expect(messages()).toHaveLength(2);
            expect(appAtomRegistry.get(financeChatPhaseAtom)).toBe(FinanceChatPhaseEnum.IDLE);
        }).pipe(Effect.provide(testLayer(() => Stream.fromIterable([DONE]), [], Duration.seconds(10))))
    );

    it.effect('interrupts the stream and runs its finalizer on stop and on reset', () => {
        const finalized = { count: 0 };
        const ask = () =>
            Stream.concat(Stream.fromIterable([TOOL]), Stream.never).pipe(
                Stream.ensuring(
                    Effect.sync(() => {
                        finalized.count += 1;
                    })
                )
            );

        return Effect.gen(function* () {
            const service = yield* FinanceChatConversationService;

            yield* service.ask('One');
            yield* settle;
            yield* service.stop();

            expect(finalized.count).toBe(1);

            yield* service.ask('Two');
            yield* settle;
            yield* service.reset;

            expect(finalized.count).toBe(2);
        }).pipe(Effect.provide(testLayer(ask)));
    });

    it.effect('ignores a question asked while an answer is running', () => {
        const calls = { count: 0 };
        const ask = () => {
            calls.count += 1;

            return Stream.concat(Stream.fromIterable([TOOL]), Stream.never);
        };

        return Effect.gen(function* () {
            const service = yield* FinanceChatConversationService;

            yield* service.ask('First');
            yield* settle;
            yield* service.ask('Second');
            yield* settle;

            expect(calls.count).toBe(1);
            expect(messages()).toHaveLength(1);
        }).pipe(Effect.provide(testLayer(ask)));
    });

    it.effect('maps a defect to an unknown error row', () =>
        Effect.gen(function* () {
            const service = yield* FinanceChatConversationService;

            yield* service.ask('Boom');
            yield* settle;

            expect(messages()).toMatchObject([
                { kind: FinanceChatMessageKindEnum.USER },
                { kind: FinanceChatMessageKindEnum.ERROR, failure: FinanceChatFailureEnum.UNKNOWN, question: 'Boom' }
            ]);
        }).pipe(Effect.provide(testLayer(() => Stream.die(new Error('boom')))))
    );
    it.effect('notes a model switch once, between the question and the answer it changes', () =>
        Effect.gen(function* () {
            const service = yield* FinanceChatConversationService;

            yield* service.ask('First');
            yield* settle;
            yield* service.ask('Second');
            yield* settle;
            yield* service.switchModelAndRetry(AiLanguageModelEnum.APPLE_FOUNDATION);
            yield* settle;

            expect(messages().map(message => message.kind)).toEqual([
                FinanceChatMessageKindEnum.USER,
                FinanceChatMessageKindEnum.ASSISTANT,
                FinanceChatMessageKindEnum.USER,
                FinanceChatMessageKindEnum.MODEL_SWITCH,
                FinanceChatMessageKindEnum.ASSISTANT
            ]);
            expect(messages()[3]).toMatchObject({ model: AiLanguageModelEnum.APPLE_FOUNDATION });
        }).pipe(Effect.provide(testLayer(answerTimeoutThenAnswer())))
    );
});
