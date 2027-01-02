import { AiLanguageModelEnum, DEFAULT_SETTINGS, SettingsRepository } from '@budgie/contracts';
import * as Clock from 'effect/Clock';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as FiberHandle from 'effect/FiberHandle';
import * as Layer from 'effect/Layer';
import * as AtomRegistry from 'effect/reactivity/AtomRegistry';
import * as Ref from 'effect/Ref';
import * as Semaphore from 'effect/Semaphore';
import * as Stream from 'effect/Stream';

import { isDefined, isNotEmptyString } from '@rnw-community/shared';

import { FinanceChatEventEnum } from '../../engine/enum/finance-chat-event.enum';
import { FinanceChatService } from '../../engine/service/finance-chat.service';
import { pickFinanceChatScope } from '../../engine/utils/pick-finance-chat-scope.util';
import { FinanceToolContextService } from '../../tool/service/finance-tool-context.service';
import { formatFinanceDay } from '../../tool/utils/format-finance-day.util';
import {
    financeChatLiveInsightKindAtom,
    financeChatLiveTextAtom,
    financeChatLiveToolAtom,
    financeChatMessagesAtom,
    financeChatPhaseAtom
} from '../constant/finance-chat-atoms.constant';
import { FinanceChatFailureEnum } from '../enum/finance-chat-failure.enum';
import { FinanceChatMessageKindEnum } from '../enum/finance-chat-message-kind.enum';
import { FinanceChatPhaseEnum } from '../enum/finance-chat-phase.enum';

import { FinanceChatSessionPort } from './finance-chat-session-port.service';

import type { FinanceChatEvent } from '../../engine/interface/finance-chat-event.type';
import type { FinanceChatTurnInterface } from '../../engine/interface/finance-chat-turn.interface';
import type { FinanceChatMessage } from '../type/finance-chat-message.type';

export class FinanceChatConversationService extends Context.Service<FinanceChatConversationService>()(
    '@budgie/finance-chat/FinanceChatConversationService',
    {
        make: Effect.gen(function* () {
            const atomRegistry = yield* AtomRegistry.AtomRegistry;
            const financeChat = yield* FinanceChatService;
            const settingsRepository = yield* SettingsRepository;
            const toolContext = yield* FinanceToolContextService;
            const openSession = yield* FinanceChatSessionPort;
            const backgroundResetMs = 30 * 60_000;
            const answerHandle = yield* FiberHandle.make();
            const backgroundedAt = yield* Ref.make<number | null>(null);
            const messageCounter = yield* Ref.make(0);
            const sessionModel = yield* Ref.make<AiLanguageModelEnum | null>(null);
            const turnModel = yield* Ref.make<AiLanguageModelEnum | null>(null);
            const partialAnswer = yield* Ref.make('');
            const transitionLock = yield* Semaphore.make(1);
            const serialized = <A, E, R>(effect: Effect.Effect<A, E, R>) => transitionLock.withPermit(effect);

            const readMessages = () => atomRegistry.get(financeChatMessagesAtom);

            const writeMessages = (messages: readonly FinanceChatMessage[]) => {
                atomRegistry.set(financeChatMessagesAtom, messages);
            };

            const clearLive = () => {
                atomRegistry.set(financeChatLiveToolAtom, null);
                atomRegistry.set(financeChatLiveInsightKindAtom, null);
                atomRegistry.set(financeChatLiveTextAtom, '');
            };

            const isAnswering = () => atomRegistry.get(financeChatPhaseAtom) === FinanceChatPhaseEnum.ANSWERING;

            const nextMessageId = Ref.updateAndGet(messageCounter, current => current + 1).pipe(
                Effect.map(count => `finance-chat-message-${count}`)
            );

            const append = Effect.fnUntraced(function* (build: (id: string) => FinanceChatMessage) {
                const id = yield* nextMessageId;

                writeMessages([...readMessages(), build(id)]);
            });

            const readFailedModel = Effect.gen(function* () {
                const model = yield* Ref.get(turnModel);

                if (isDefined(model)) {
                    return model;
                }

                return yield* settingsRepository.getSettings().pipe(
                    Effect.map(settings => settings.aiLanguageModel),
                    Effect.orElseSucceed(() => DEFAULT_SETTINGS.aiLanguageModel)
                );
            });

            const appendFailure = Effect.fnUntraced(function* (failure: FinanceChatFailureEnum, question: string) {
                const model = yield* readFailedModel;
                const partialText = (yield* Ref.get(partialAnswer)).trim();
                const partialId = yield* nextMessageId;
                const errorId = yield* nextMessageId;
                const partial: FinanceChatMessage[] = isNotEmptyString(partialText)
                    ? [{ kind: FinanceChatMessageKindEnum.ASSISTANT, id: partialId, text: partialText, sources: [], isPartial: true }]
                    : [];

                writeMessages([
                    ...readMessages(),
                    ...partial,
                    { kind: FinanceChatMessageKindEnum.ERROR, id: errorId, failure, question, model }
                ]);
                yield* Ref.set(partialAnswer, '');
            }, Effect.uninterruptible);

            const commitAnswer = Effect.fnUntraced(function* (build: (id: string) => FinanceChatMessage) {
                clearLive();
                yield* append(build);
                yield* Ref.set(partialAnswer, '');
            }, Effect.uninterruptible);

            const dropTurnOutcome = () => {
                const messages = readMessages();

                writeMessages(messages.slice(0, messages.findLastIndex(message => message.kind === FinanceChatMessageKindEnum.USER) + 1));
            };

            const readRetryableQuestion = (): string | null => {
                const last = readMessages().at(-1);

                if (last?.kind === FinanceChatMessageKindEnum.ERROR || last?.kind === FinanceChatMessageKindEnum.UNSUPPORTED_LANGUAGE) {
                    return last.question;
                }

                return null;
            };

            const readConversation = () => readMessages().filter(message => message.kind !== FinanceChatMessageKindEnum.MODEL_SWITCH);

            const buildHistory = (messages: readonly FinanceChatMessage[]): FinanceChatTurnInterface[] =>
                messages.flatMap((message, index) => {
                    const previous = messages[index - 1];

                    if (
                        message.kind !== FinanceChatMessageKindEnum.ASSISTANT ||
                        message.isPartial ||
                        index === 0 ||
                        previous.kind !== FinanceChatMessageKindEnum.USER
                    ) {
                        return [];
                    }

                    const latest = index === messages.length - 1;
                    const scope = latest ? pickFinanceChatScope(message.sources.at(0)) : {};

                    return [
                        {
                            question: previous.text,
                            ...scope,
                            ...(latest && isDefined(message.tableSnapshot) && { tableSnapshot: message.tableSnapshot })
                        }
                    ];
                });

            const markModelSwitch = Effect.fnUntraced(function* (model: AiLanguageModelEnum) {
                const messages = readMessages();
                const questionIndex = messages.findLastIndex(message => message.kind === FinanceChatMessageKindEnum.USER);
                const turnStart = questionIndex === -1 ? messages.length : questionIndex;
                const before = messages.slice(0, turnStart);
                const hasMarker = before.at(-1)?.kind === FinanceChatMessageKindEnum.MODEL_SWITCH;
                const kept = hasMarker ? before.slice(0, -1) : before;

                if (!kept.some(message => message.kind === FinanceChatMessageKindEnum.USER)) {
                    yield* Ref.set(sessionModel, model);
                }

                const firstModel = (yield* Ref.get(sessionModel)) ?? model;
                const lastMarker = kept.findLast(message => message.kind === FinanceChatMessageKindEnum.MODEL_SWITCH);
                const announcedModel = lastMarker?.kind === FinanceChatMessageKindEnum.MODEL_SWITCH ? lastMarker.model : firstModel;
                const isSwitched = announcedModel !== model;

                if (!hasMarker && !isSwitched) {
                    return;
                }

                const marker: FinanceChatMessage[] = isSwitched
                    ? [{ kind: FinanceChatMessageKindEnum.MODEL_SWITCH, id: yield* nextMessageId, model }]
                    : [];

                writeMessages([...kept, ...marker, ...messages.slice(turnStart)]);
            });

            const handleEvent = Effect.fnUntraced(function* (event: FinanceChatEvent, today: string, baseCurrency: string) {
                switch (event.type) {
                    case FinanceChatEventEnum.TEXT_SNAPSHOT: {
                        yield* Ref.set(partialAnswer, event.text);
                        atomRegistry.set(financeChatLiveTextAtom, event.text);

                        if (isNotEmptyString(event.text)) {
                            atomRegistry.set(financeChatLiveToolAtom, null);
                            atomRegistry.set(financeChatLiveInsightKindAtom, null);
                        }

                        return;
                    }
                    case FinanceChatEventEnum.TOOL_STARTED: {
                        atomRegistry.set(financeChatLiveTextAtom, '');
                        atomRegistry.set(financeChatLiveInsightKindAtom, event.insightKind ?? null);
                        atomRegistry.set(financeChatLiveToolAtom, event.tool);
                        yield* Ref.set(partialAnswer, '');

                        return;
                    }
                    case FinanceChatEventEnum.ANSWER_DONE: {
                        const source = event.sources.length === 1 ? event.sources.at(0) : null;

                        yield* commitAnswer(id => ({
                            kind: FinanceChatMessageKindEnum.ASSISTANT,
                            id,
                            text: event.text,
                            sources: event.sources,
                            ...(isDefined(source) && isDefined(source.visual) && { tableSnapshot: { source, today, baseCurrency } }),
                            isPartial: false
                        }));

                        return;
                    }
                    case FinanceChatEventEnum.ANSWER_FALLBACK: {
                        yield* commitAnswer(id => ({ kind: FinanceChatMessageKindEnum.FALLBACK, id }));

                        break;
                    }
                    default: {
                        break;
                    }
                }
            });

            const answer = Effect.fnUntraced(function* (question: string, model: AiLanguageModelEnum) {
                const context = yield* toolContext.load();
                const today = formatFinanceDay(context.now);
                const history = buildHistory(readConversation().slice(0, -1));

                yield* markModelSwitch(model);
                yield* financeChat
                    .ask({
                        history,
                        question,
                        today,
                        baseCurrency: context.currencyCode,
                        baseCurrencySymbol: context.symbol,
                        language: context.language
                    })
                    .pipe(Stream.runForEach(event => handleEvent(event, today, context.currencyCode)));
            });

            const appendUnsupportedLanguage = Effect.fnUntraced(function* (question: string) {
                yield* append(id => ({
                    kind: FinanceChatMessageKindEnum.UNSUPPORTED_LANGUAGE,
                    id,
                    question
                }));
            });

            const finishAnswer = Effect.sync(() => {
                clearLive();
                atomRegistry.set(financeChatPhaseAtom, FinanceChatPhaseEnum.IDLE);
            });

            const guardedAnswer = (question: string) =>
                settingsRepository.getSettings().pipe(
                    Effect.tap(settings =>
                        Ref.set(turnModel, settings.aiLanguageModel).pipe(
                            Effect.andThen(Ref.update(sessionModel, current => current ?? settings.aiLanguageModel))
                        )
                    ),
                    Effect.flatMap(settings => Effect.scoped(Effect.andThen(openSession(), answer(question, settings.aiLanguageModel)))),
                    Effect.catchTags({
                        UnsupportedLanguageError: () => appendUnsupportedLanguage(question),
                        ChatModelUnavailableError: () => appendFailure(FinanceChatFailureEnum.MODEL_UNAVAILABLE, question),
                        ChatContextExceededError: () => appendFailure(FinanceChatFailureEnum.CONTEXT_EXCEEDED, question),
                        ChatTimeoutError: () => appendFailure(FinanceChatFailureEnum.TIMEOUT, question),
                        ChatGuardrailError: () => appendFailure(FinanceChatFailureEnum.GUARDRAIL, question),
                        DbError: () => appendFailure(FinanceChatFailureEnum.DATABASE, question)
                    }),
                    Effect.catchDefect(defect =>
                        Effect.logError(defect).pipe(Effect.andThen(appendFailure(FinanceChatFailureEnum.UNKNOWN, question)))
                    ),
                    Effect.andThen(finishAnswer)
                );

            const startAnswer = Effect.fnUntraced(function* (question: string) {
                clearLive();
                yield* Ref.set(partialAnswer, '');
                yield* Ref.set(turnModel, null);
                atomRegistry.set(financeChatPhaseAtom, FinanceChatPhaseEnum.ANSWERING);
                yield* FiberHandle.run(answerHandle, guardedAnswer(question));
            });

            const stopAnswer = FiberHandle.clear(answerHandle).pipe(Effect.andThen(finishAnswer));

            const interruptAnswer = Effect.fnUntraced(function* (failure: FinanceChatFailureEnum) {
                if (!isAnswering()) {
                    return;
                }

                yield* FiberHandle.clear(answerHandle);

                const last = readConversation().at(-1);
                const commitFailure = last?.kind === FinanceChatMessageKindEnum.USER ? appendFailure(failure, last.text) : Effect.void;

                yield* commitFailure.pipe(Effect.andThen(finishAnswer), Effect.uninterruptible);
            });

            const resetSession = stopAnswer.pipe(
                Effect.andThen(Ref.set(sessionModel, null)),
                Effect.andThen(Ref.set(turnModel, null)),
                Effect.andThen(Ref.set(partialAnswer, '')),
                Effect.andThen(
                    Effect.sync(() => {
                        writeMessages([]);
                    })
                )
            );

            return {
                ask: Effect.fn('FinanceChatConversationService.ask')(function* (question: string) {
                    if (isAnswering()) {
                        return;
                    }

                    yield* append(id => ({ kind: FinanceChatMessageKindEnum.USER, id, text: question }));
                    yield* startAnswer(question);
                }, serialized),
                retry: Effect.fn('FinanceChatConversationService.retry')(function* () {
                    const question = readRetryableQuestion();

                    if (isAnswering() || !isDefined(question)) {
                        return;
                    }

                    dropTurnOutcome();
                    yield* startAnswer(question);
                }, serialized),
                stop: Effect.fn('FinanceChatConversationService.stop')(function* () {
                    yield* interruptAnswer(FinanceChatFailureEnum.STOPPED);
                }, serialized),
                reset: serialized(resetSession),
                switchModelAndRetry: Effect.fn('FinanceChatConversationService.switchModelAndRetry')(function* (
                    model: AiLanguageModelEnum
                ) {
                    if (isAnswering()) {
                        return;
                    }

                    yield* settingsRepository.update({ aiLanguageModel: model });

                    const question = readRetryableQuestion();

                    if (isDefined(question)) {
                        dropTurnOutcome();
                        yield* startAnswer(question);
                    }
                }, serialized),
                markBackgrounded: Effect.fn('FinanceChatConversationService.markBackgrounded')(function* () {
                    const now = yield* Clock.currentTimeMillis;

                    yield* Ref.set(backgroundedAt, now);
                    yield* interruptAnswer(FinanceChatFailureEnum.INTERRUPTED);
                }, serialized),
                resumeFromBackground: Effect.fn('FinanceChatConversationService.resumeFromBackground')(function* () {
                    const since = yield* Ref.getAndSet(backgroundedAt, null);
                    const now = yield* Clock.currentTimeMillis;

                    if (isDefined(since) && now - since >= backgroundResetMs) {
                        yield* resetSession;
                    }
                }, serialized)
            };
        })
    }
) {
    static readonly layer = Layer.effect(FinanceChatConversationService, FinanceChatConversationService.make).pipe(
        Layer.provide([SettingsRepository.layer, FinanceToolContextService.layer, FinanceChatService.layer])
    );
}
