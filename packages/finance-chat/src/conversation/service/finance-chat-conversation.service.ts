import { AiLanguageModelEnum, InstrumentRepository, SettingsRepository, logAndContinue } from '@budgie/contracts';
import * as Clock from 'effect/Clock';
import * as Context from 'effect/Context';
import * as DateTime from 'effect/DateTime';
import * as Duration from 'effect/Duration';
import * as Effect from 'effect/Effect';
import * as FiberHandle from 'effect/FiberHandle';
import * as Layer from 'effect/Layer';
import * as AtomRegistry from 'effect/reactivity/AtomRegistry';
import * as Ref from 'effect/Ref';
import * as Stream from 'effect/Stream';

import { isDefined, isNotEmptyString } from '@rnw-community/shared';

import { FinanceChatEventEnum } from '../../engine/enum/finance-chat-event.enum';
import { FinanceChatService } from '../../engine/service/finance-chat.service';
import { FinanceChatHostConfig } from '../../tool/service/finance-chat-host-config.service';
import { formatFinanceDay } from '../../tool/utils/format-finance-day.util';
import {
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
            const instrumentRepository = yield* InstrumentRepository;
            const openSession = yield* FinanceChatSessionPort;
            const hostConfig = yield* FinanceChatHostConfig;
            const backgroundResetMs = Duration.toMillis(Duration.minutes(30));
            const answerHandle = yield* FiberHandle.make();
            const backgroundedAt = yield* Ref.make<number | null>(null);
            const messageCounter = yield* Ref.make(0);
            const answeredModel = yield* Ref.make<AiLanguageModelEnum | null>(null);

            const readMessages = () => atomRegistry.get(financeChatMessagesAtom);

            const writeMessages = (messages: readonly FinanceChatMessage[]) => {
                atomRegistry.set(financeChatMessagesAtom, messages);
            };

            const clearLive = () => {
                atomRegistry.set(financeChatLiveToolAtom, null);
                atomRegistry.set(financeChatLiveTextAtom, '');
            };

            const isAnswering = () => atomRegistry.get(financeChatPhaseAtom) === FinanceChatPhaseEnum.ANSWERING;

            const append = Effect.fnUntraced(function* (build: (id: string) => FinanceChatMessage) {
                const count = yield* Ref.updateAndGet(messageCounter, current => current + 1);

                writeMessages([...readMessages(), build(`finance-chat-message-${count}`)]);
            });

            const appendFailure = (failure: FinanceChatFailureEnum, question: string) =>
                append(id => ({ kind: FinanceChatMessageKindEnum.ERROR, id, failure, question }));

            const dropLast = () => {
                writeMessages(readMessages().slice(0, -1));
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

                    return message.kind === FinanceChatMessageKindEnum.ASSISTANT &&
                        isDefined(previous) &&
                        previous.kind === FinanceChatMessageKindEnum.USER
                        ? [{ question: previous.text, answer: message.text, sources: message.sources }]
                        : [];
                });

            const markModelSwitch = Effect.fnUntraced(function* (model: AiLanguageModelEnum) {
                const previousModel = yield* Ref.get(answeredModel);

                if (readMessages().at(-1)?.kind === FinanceChatMessageKindEnum.MODEL_SWITCH) {
                    dropLast();
                }

                if (isDefined(previousModel) && previousModel !== model) {
                    yield* append(id => ({ kind: FinanceChatMessageKindEnum.MODEL_SWITCH, id, model }));
                }
            });

            const handleEvent = Effect.fnUntraced(function* (
                event: FinanceChatEvent,
                model: AiLanguageModelEnum,
                isNoticeDismissed: boolean
            ) {
                switch (event.type) {
                    case FinanceChatEventEnum.TEXT_SNAPSHOT: {
                        atomRegistry.set(financeChatLiveTextAtom, event.text);

                        if (isNotEmptyString(event.text)) {
                            atomRegistry.set(financeChatLiveToolAtom, null);
                        }

                        return;
                    }
                    case FinanceChatEventEnum.TOOL_STARTED: {
                        atomRegistry.set(financeChatLiveTextAtom, '');
                        atomRegistry.set(financeChatLiveToolAtom, event.tool);

                        return;
                    }
                    case FinanceChatEventEnum.ANSWER_DONE: {
                        clearLive();
                        yield* append(id => ({ kind: FinanceChatMessageKindEnum.ASSISTANT, id, text: event.text, sources: event.sources }));
                        yield* Ref.set(answeredModel, model);

                        if (!isNoticeDismissed) {
                            yield* settingsRepository.update({ isFinanceChatModelNoticeDismissed: true }).pipe(logAndContinue);
                        }

                        return;
                    }
                    case FinanceChatEventEnum.ANSWER_FALLBACK: {
                        clearLive();
                        yield* append(id => ({ kind: FinanceChatMessageKindEnum.FALLBACK, id }));
                        yield* Ref.set(answeredModel, model);

                        break;
                    }
                    default: {
                        break;
                    }
                }
            });

            const answer = Effect.fnUntraced(function* (question: string) {
                const settings = yield* settingsRepository.getSettings();
                const instrument = isDefined(settings.defaultInstrumentId)
                    ? yield* instrumentRepository.findById(settings.defaultInstrumentId)
                    : null;
                const today = yield* DateTime.nowAsDate;
                const history = buildHistory(readConversation().slice(0, -1));

                yield* markModelSwitch(settings.aiLanguageModel);
                yield* financeChat
                    .ask({
                        history,
                        question,
                        today: formatFinanceDay(today),
                        baseCurrency: instrument?.code ?? hostConfig.defaultInstrument.code
                    })
                    .pipe(
                        Stream.runForEach(event => handleEvent(event, settings.aiLanguageModel, settings.isFinanceChatModelNoticeDismissed))
                    );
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
                Effect.scoped(Effect.andThen(openSession(), answer(question))).pipe(
                    Effect.catchTags({
                        UnsupportedLanguageError: () => appendUnsupportedLanguage(question),
                        ChatModelUnavailableError: () => appendFailure(FinanceChatFailureEnum.MODEL_UNAVAILABLE, question),
                        ChatContextExceededError: () => appendFailure(FinanceChatFailureEnum.CONTEXT_EXCEEDED, question),
                        ChatTimeoutError: () => appendFailure(FinanceChatFailureEnum.TIMEOUT, question),
                        ChatGuardrailError: () => appendFailure(FinanceChatFailureEnum.GUARDRAIL, question),
                        DbError: () => appendFailure(FinanceChatFailureEnum.DATABASE, question)
                    }),
                    Effect.tapDefect(defect =>
                        Effect.logError(`Finance chat answer failed: ${defect instanceof Error ? defect.name : typeof defect}`)
                    ),
                    Effect.catchDefect(() => appendFailure(FinanceChatFailureEnum.UNKNOWN, question)),
                    Effect.ensuring(finishAnswer)
                );

            const startAnswer = Effect.fnUntraced(function* (question: string) {
                clearLive();
                atomRegistry.set(financeChatPhaseAtom, FinanceChatPhaseEnum.ANSWERING);
                yield* FiberHandle.run(answerHandle, guardedAnswer(question));
            });

            const stopAnswer = FiberHandle.clear(answerHandle).pipe(Effect.andThen(finishAnswer));

            const interruptAnswer = Effect.fnUntraced(function* (failure: FinanceChatFailureEnum) {
                if (!isAnswering()) {
                    return;
                }

                const last = readConversation().at(-1);

                yield* stopAnswer;

                if (last?.kind === FinanceChatMessageKindEnum.USER) {
                    yield* appendFailure(failure, last.text);
                }
            });

            const resetSession = stopAnswer.pipe(
                Effect.andThen(Ref.set(answeredModel, null)),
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
                }),
                retry: Effect.fn('FinanceChatConversationService.retry')(function* () {
                    const question = readRetryableQuestion();

                    if (isAnswering() || !isDefined(question)) {
                        return;
                    }

                    dropLast();
                    yield* startAnswer(question);
                }),
                stop: Effect.fn('FinanceChatConversationService.stop')(function* () {
                    yield* interruptAnswer(FinanceChatFailureEnum.STOPPED);
                }),
                reset: resetSession,
                switchModelAndRetry: Effect.fn('FinanceChatConversationService.switchModelAndRetry')(function* (
                    model: AiLanguageModelEnum
                ) {
                    if (isAnswering()) {
                        return;
                    }

                    yield* settingsRepository.update({ aiLanguageModel: model });

                    const question = readRetryableQuestion();

                    if (isDefined(question)) {
                        dropLast();
                        yield* startAnswer(question);
                    }
                }),
                markBackgrounded: Effect.fn('FinanceChatConversationService.markBackgrounded')(function* () {
                    const now = yield* Clock.currentTimeMillis;

                    yield* Ref.set(backgroundedAt, now);
                    yield* interruptAnswer(FinanceChatFailureEnum.INTERRUPTED);
                }),
                resumeFromBackground: Effect.fn('FinanceChatConversationService.resumeFromBackground')(function* () {
                    const since = yield* Ref.getAndSet(backgroundedAt, null);
                    const now = yield* Clock.currentTimeMillis;

                    if (isDefined(since) && now - since >= backgroundResetMs) {
                        yield* resetSession;
                    }
                })
            };
        })
    }
) {
    static readonly layer = Layer.effect(FinanceChatConversationService, FinanceChatConversationService.make).pipe(
        Layer.provide([SettingsRepository.layer, InstrumentRepository.layer, FinanceChatService.layer])
    );
}
