import { AccountTypeEnum, convertToMicroUnits, LanguageEnum } from '@budgie/contracts';
import { FinanceChatToolEnum, FinanceToolRejectionEnum } from '@budgie/finance-chat';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Schema from 'effect/Schema';

import { NativeCallError } from '../src/@generic/error/native-call.error';
import { FinanceEngineNative } from '../src/finance-chat/service/finance-engine-native.service';
import { FinanceEngineService } from '../src/finance-chat/service/finance-engine.service';

import type { FinanceToolObservationInterface } from '@budgie/finance-chat';

const observation: FinanceToolObservationInterface = {
    tool: FinanceChatToolEnum.ACCOUNT_BALANCES,
    input: { arguments: {} },
    question: 'Net worth?',
    today: '2026-12-17',
    baseCurrency: 'EUR',
    baseCurrencySymbol: '€',
    insight: null,
    result: {
        summary: [{ key: 'net_worth', value: '-€3.21' }],
        rows: [],
        resolvedPeriod: null,
        periods: [],
        resolvedNames: [],
        note: null,
        visual: null,
        balanceSnapshot: {
            currencyCode: 'EUR',
            language: LanguageEnum.DE,
            now: new Date(2026, 11, 17, 23),
            netWorth: convertToMicroUnits(-3.21),
            accounts: [
                {
                    type: AccountTypeEnum.DEBT,
                    isActive: true,
                    isSharedByOther: false,
                    includeInNetWorth: true,
                    convertedBalance: convertToMicroUnits(-3.21)
                },
                {
                    type: AccountTypeEnum.BANK,
                    isActive: false,
                    isSharedByOther: true,
                    includeInNetWorth: false,
                    convertedBalance: convertToMicroUnits(10)
                }
            ]
        }
    }
};

const facts = {
    tool: observation.tool,
    aggregation: 'NET_WORTH',
    currency: 'EUR',
    asOf: observation.today,
    accounts: ['0'],
    resolvedPeriod: null,
    names: [],
    periods: [],
    net_worth_minor: -321
};
const rejection = { tool: observation.tool, rejection: FinanceToolRejectionEnum.INVALID_ARGUMENTS };
const encode = Schema.encodeSync(Schema.fromJsonString(Schema.Unknown));
const compare = (native: FinanceEngineNative['Service'], call = observation) =>
    Effect.flatMap(FinanceEngineService, engine => engine.compareTool(call)).pipe(
        Effect.provide(FinanceEngineService.layer.pipe(Layer.provide(Layer.succeed(FinanceEngineNative, native))))
    );

describe('finance engine shadow', () => {
    it.effect('uses normalized arguments, caller context and anonymous base-currency minor units', () =>
        Effect.gen(function* () {
            const matches = yield* compare(request =>
                Effect.gen(function* () {
                    const payload = yield* Schema.decodeEffect(Schema.fromJsonString(Schema.Unknown))(request).pipe(Effect.orDie);

                    expect(payload).toEqual({
                        action: { tool: FinanceChatToolEnum.ACCOUNT_BALANCES, arguments: {} },
                        context: {
                            question: observation.question,
                            baseCurrency: 'EUR',
                            baseCurrencySymbol: '€',
                            clock: observation.today,
                            insight: null
                        },
                        household: {
                            id: 'shadow',
                            locale: 'de',
                            accounts: [
                                { name: '0', type: 'debt', active: true, owned: true, in_net_worth: true, balance_minor: -321 },
                                { name: '1', type: 'bank', active: false, owned: false, in_net_worth: false, balance_minor: 1000 }
                            ],
                            transactions: [],
                            budgets: [],
                            recurring: []
                        }
                    });

                    return encode(facts);
                })
            );

            expect(matches).toBe(true);
        })
    );

    it.effect.each([
        { net_worth_minor: -320 },
        { accounts: ['1'] },
        { asOf: '2026-12-18' },
        { currency: 'USD' },
        { aggregation: 'TOTAL' },
        { resolvedPeriod: 'LAST_MONTH' },
        { periods: [['2026-12-01', observation.today]] },
        { names: ['Other'] }
    ])('detects changed facts or scope %j', difference =>
        Effect.gen(function* () {
            expect(yield* compare(() => Effect.succeed(encode({ ...facts, ...difference })))).toBe(false);
        })
    );

    it.effect('distinguishes rejection from an accepted call in both directions', () =>
        Effect.gen(function* () {
            const invalid: FinanceToolObservationInterface = {
                ...observation,
                result: FinanceToolRejectionEnum.INVALID_ARGUMENTS,
                input: { argumentsJson: '{' }
            };

            expect(yield* compare(() => Effect.succeed(encode(rejection)), invalid)).toBe(true);
            expect(yield* compare(() => Effect.succeed(encode(facts)), invalid)).toBe(false);
            expect(yield* compare(() => Effect.succeed(encode(rejection)))).toBe(false);
            expect(
                yield* compare(() => Effect.succeed(encode(rejection)), {
                    ...invalid,
                    result: FinanceToolRejectionEnum.UNSUPPORTED_SCENARIO
                })
            ).toBe(false);
        })
    );

    it.effect.each(['{', '{}', encode({ ...facts, net_worth_minor: 1.5 }), encode({ ...facts, net_worth_minor: '-321' })])(
        'rejects invalid facts %s',
        response =>
            Effect.gen(function* () {
                expect(yield* Effect.flip(compare(() => Effect.succeed(response)))).toMatchObject({ _tag: 'SchemaError' });
            })
    );

    it.effect('preserves a native failure for the app edge', () =>
        Effect.gen(function* () {
            const failure = NativeCallError.make({ cause: new Error('Unavailable') });

            expect(yield* Effect.flip(compare(() => Effect.fail(failure)))).toBe(failure);
        })
    );
});
