import * as Arr from 'effect/Array';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Stream from 'effect/Stream';
import * as TestClock from 'effect/testing/TestClock';

import { FINANCE_CHAT_CHARACTERS_PER_TOKEN } from '../../src/finance-chat/constant/finance-chat-limit.constant';
import { QWEN_1_7B_FINANCE_CHAT_PROFILE } from '../../src/finance-chat/constant/finance-chat-profile.constant';
import { FinanceChatEventEnum } from '../../src/finance-chat/enum/finance-chat-event.enum';
import { FinanceChatModel } from '../../src/finance-chat/service/finance-chat-model.service';
import { FinanceChatService } from '../../src/finance-chat/service/finance-chat.service';
import { FinanceToolset } from '../../src/finance-chat/service/finance-toolset.service';

import { VALID_SPENDING_ARGUMENTS } from './finance-tool-fixture';

import type { FinanceChatToolEnum } from '../../src/finance-chat/enum/finance-chat-tool.enum';
import type { FinanceChatAskInterface } from '../../src/finance-chat/interface/finance-chat-ask.interface';
import type { FinanceChatModelEvent } from '../../src/finance-chat/interface/finance-chat-model-event.type';
import type { FinanceChatModelInterface } from '../../src/finance-chat/interface/finance-chat-model.interface';
import type { FinanceChatProfileInterface } from '../../src/finance-chat/interface/finance-chat-profile.interface';
import type { FinanceChatRequestInterface } from '../../src/finance-chat/interface/finance-chat-request.interface';
import type { FinanceChatSourceInterface } from '../../src/finance-chat/interface/finance-chat-source.interface';
import type { FinanceChatTurnInterface } from '../../src/finance-chat/interface/finance-chat-turn.interface';
import type { FinanceToolDefinitionInterface } from '../../src/finance-chat/interface/finance-tool-definition.interface';
import type { FinanceToolExecutor } from '../../src/finance-chat/interface/finance-tool-executor.type';

export interface ToolCallInterface {
    readonly name: string;
    readonly argumentsJson: string;
}

export type RespondType = (
    request: FinanceChatRequestInterface,
    executeTool: FinanceToolExecutor,
    attempt: number
) => ReturnType<FinanceChatModelInterface['respond']>;

export const ASK_INPUT: FinanceChatAskInterface = {
    history: [],
    question: 'How much did I spend on food in October?',
    today: '2025-11-28',
    baseCurrency: 'EUR'
};

export const VALID_CALL: ToolCallInterface = { name: 'SPENDING_SUMMARY', argumentsJson: VALID_SPENDING_ARGUMENTS };

export const withProfile = (overrides: Partial<FinanceChatProfileInterface>): FinanceChatProfileInterface => ({
    ...QWEN_1_7B_FINANCE_CHAT_PROFILE,
    ...overrides
});

export const textSnapshot = (text: string): FinanceChatModelEvent => ({ type: FinanceChatEventEnum.TEXT_SNAPSHOT, text });

export const toolStarted = (tool: string): FinanceChatModelEvent => ({ type: FinanceChatEventEnum.TOOL_STARTED, tool });

export const answerDone = (text: string): FinanceChatModelEvent => ({ type: FinanceChatEventEnum.ANSWER_DONE, text });

export const makeTurn = (
    index: number,
    sources: readonly FinanceChatSourceInterface[] = [],
    answer = `a${index}`
): FinanceChatTurnInterface => ({
    question: `q${index}`,
    answer,
    sources
});

export const makeSource = (
    tool: FinanceChatToolEnum,
    resolvedPeriod: string | null,
    resolvedNames: readonly string[]
): FinanceChatSourceInterface => ({
    tool,
    resolvedPeriod,
    resolvedNames
});

export const makeScriptedModel = (respond: RespondType, initialProfile: FinanceChatProfileInterface = QWEN_1_7B_FINANCE_CHAT_PROFILE) => {
    const requests: FinanceChatRequestInterface[] = [];
    const state = { profile: initialProfile };
    const model: FinanceChatModelInterface = {
        profile: Effect.sync(() => state.profile),
        respond: (request, executeTool) => {
            requests.push(request);

            return respond(request, executeTool, requests.length);
        },
        countTokens: text => Effect.succeed(Math.ceil(text.length / FINANCE_CHAT_CHARACTERS_PER_TOKEN))
    };

    return {
        requests,
        layer: Layer.succeed(FinanceChatModel, model),
        setProfile: (profile: FinanceChatProfileInterface) =>
            Effect.sync(() => {
                state.profile = profile;
            })
    };
};

export type ScriptedModelType = ReturnType<typeof makeScriptedModel>;

export const runToolCalls = (calls: readonly ToolCallInterface[], executeTool: FinanceToolExecutor, outputs: string[]) =>
    Stream.fromIterable(calls).pipe(
        Stream.flatMap(call =>
            Stream.make(toolStarted(call.name)).pipe(
                Stream.concat(
                    Stream.fromEffectDrain(
                        executeTool(call.name, call.argumentsJson).pipe(Effect.tap(output => Effect.sync(() => outputs.push(output))))
                    )
                )
            )
        )
    );

export const makeToolCallingRespond =
    (calls: readonly ToolCallInterface[], answer: string, outputs: string[]): RespondType =>
    (_request, executeTool) =>
        runToolCalls(calls, executeTool, outputs).pipe(Stream.concat(Stream.make(textSnapshot(answer), answerDone(answer))));

export const makeServiceLayer = (scripted: ScriptedModelType, tools: readonly FinanceToolDefinitionInterface[]) =>
    FinanceChatService.layer.pipe(Layer.provide([scripted.layer, Layer.succeed(FinanceToolset, tools)]));

export const runAsk = (scripted: ScriptedModelType, tools: readonly FinanceToolDefinitionInterface[], input = ASK_INPUT) =>
    Effect.flatMap(FinanceChatService, service => service.ask(input).pipe(Stream.runCollect)).pipe(
        Effect.provide(makeServiceLayer(scripted, tools))
    );

export const runAskFailure = (scripted: ScriptedModelType, tools: readonly FinanceToolDefinitionInterface[] = [], input = ASK_INPUT) =>
    Effect.flatMap(FinanceChatService, service => service.ask(input).pipe(Stream.runCollect, Effect.flip)).pipe(
        Effect.provide(makeServiceLayer(scripted, tools))
    );

export const advance = (seconds: number) =>
    Effect.forEach(
        Arr.range(1, seconds),
        () => Effect.forEach(Arr.range(1, 5), () => Effect.yieldNow, { discard: true }).pipe(Effect.andThen(TestClock.adjust('1 second'))),
        { discard: true }
    );
