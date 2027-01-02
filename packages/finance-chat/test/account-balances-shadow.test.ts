import { convertToMicroUnits, LanguageEnum } from '@budgie/contracts';
import { expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Queue from 'effect/Queue';
import * as Stream from 'effect/Stream';

import { FinanceChatEventEnum } from '../src/engine/enum/finance-chat-event.enum';
import { FinanceChatToolEnum } from '../src/engine/enum/finance-chat-tool.enum';
import { FinanceToolRejectionEnum } from '../src/engine/enum/finance-tool-rejection.enum';
import { FinanceChatService } from '../src/engine/service/finance-chat.service';
import { FinanceToolset } from '../src/engine/service/finance-toolset.service';
import { FinanceBalanceQuery } from '../src/query/service/finance-balance-query.service';
import { AccountBalancesTool } from '../src/tool/service/account-balances-tool.service';
import { FinanceChatHostConfig } from '../src/tool/service/finance-chat-host-config.service';
import { FinanceToolContextService } from '../src/tool/service/finance-tool-context.service';

import { ASK_INPUT, makeScriptedModel, makeToolCallingRespond } from './harness/finance-chat-harness';
import { TestDbLayer } from './test-context';

import type { FinanceToolObservationInterface } from '../src/tool/interface/finance-tool-observation.interface';

it.effect('observes malformed and normalized balance calls without waiting for the shadow to finish', () =>
    Effect.gen(function* () {
        const name = FinanceChatToolEnum.ACCOUNT_BALANCES;
        const captured = yield* Queue.unbounded<FinanceToolObservationInterface>();
        const outputs: string[] = [];
        const model = makeScriptedModel(
            makeToolCallingRespond(
                [
                    { name, argumentsJson: '{' },
                    { name, argumentsJson: '{"unused":true}' }
                ],
                outputs
            )
        );
        const config = Layer.succeed(FinanceChatHostConfig, {
            defaultInstrument: { id: 1, symbol: '€', code: 'EUR' },
            defaultDecimalPlaces: 2,
            observeTool: observation =>
                Queue.offer(captured, observation).pipe(
                    Effect.andThen(observation.result === FinanceToolRejectionEnum.INVALID_ARGUMENTS ? Effect.void : Effect.never)
                )
        });
        const toolset = Layer.effect(
            FinanceToolset,
            Effect.map(AccountBalancesTool, tool => [tool, { ...tool, name: FinanceChatToolEnum.BUDGET_STATUS }])
        ).pipe(
            Layer.provide(Layer.effect(AccountBalancesTool, AccountBalancesTool.make)),
            Layer.provide([
                Layer.mock(FinanceBalanceQuery)({
                    accounts: () => Effect.succeed([]),
                    netWorth: () => Effect.succeed(convertToMicroUnits(5))
                }),
                Layer.mock(FinanceToolContextService)({
                    load: () =>
                        Effect.succeed({
                            now: new Date(2025, 10, 28),
                            language: LanguageEnum.EN,
                            instrumentId: 1,
                            symbol: '€',
                            currencyCode: 'EUR',
                            isRunwayCryptoIncluded: false,
                            formatPlanAmount: String,
                            formatAmount: String
                        })
                })
            ])
        );
        const layer = FinanceChatService.layer.pipe(Layer.provide([model.layer, toolset]), Layer.provide(config));
        const input = { ...ASK_INPUT, question: 'Net worth?', baseCurrencySymbol: '€' };

        yield* Effect.gen(function* () {
            const chat = yield* FinanceChatService;
            const events = yield* Stream.runCollect(chat.ask(input));
            const observations = [yield* Queue.take(captured), yield* Queue.take(captured)];

            expect(observations[0].clock).toBeInstanceOf(Date);
            expect(outputs).toHaveLength(1);
            expect(events.at(-1)?.type).toBe(FinanceChatEventEnum.ANSWER_DONE);
            expect(observations).toContainEqual(
                expect.objectContaining({ result: FinanceToolRejectionEnum.INVALID_ARGUMENTS, input: { argumentsJson: '{' } })
            );
            expect(observations.find(call => call.result !== FinanceToolRejectionEnum.INVALID_ARGUMENTS)).toMatchObject({
                input: { arguments: {} },
                direct: false,

                result: { summary: [{ key: 'net_worth', value: String(convertToMicroUnits(5)) }] },
                question: input.question,
                today: input.today,
                insight: null,
                baseCurrency: 'EUR',
                baseCurrencySymbol: '€'
            });
            yield* Stream.runDrain(chat.ask({ ...input, question: 'Liege ich im Budget?' }));
            expect(yield* Queue.take(captured)).toMatchObject({
                direct: true,
                language: LanguageEnum.DE,
                tool: FinanceChatToolEnum.BUDGET_STATUS,
                input: { arguments: {} }
            });
        }).pipe(Effect.provide([layer, TestDbLayer]));
    })
);
