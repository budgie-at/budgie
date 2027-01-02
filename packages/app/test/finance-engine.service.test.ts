import { LanguageEnum } from '@budgie/contracts';
import { FinanceChatToolEnum, FinanceToolRejectionEnum } from '@budgie/finance-chat';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { NativeCallError } from '../src/@generic/error/native-call.error';
import { FinanceEngineNative } from '../src/finance-chat/service/finance-engine-native.service';
import { FinanceEngineService } from '../src/finance-chat/service/finance-engine.service';
import { FinanceHouseholdService } from '../src/finance-chat/service/finance-household.service';
import { compareFinanceFacts } from '../src/finance-chat/utils/compare-finance-facts.util';
import { prepareFinanceComparison } from '../src/finance-chat/utils/prepare-finance-comparison.util';

import { inertDbLayer } from './fixture/inert-db-layer';

import type { FinanceHousehold } from '../src/finance-chat/interface/finance-household.type';
import type { FinanceToolObservationInterface } from '@budgie/finance-chat';

const household: FinanceHousehold = {
    currency: 'EUR',
    symbol: '€',
    locale: LanguageEnum.EN,
    showCents: true,
    roundHalfEven: false,
    runwayCrypto: false,
    runwayMonths: [],
    accounts: [],
    categories: [],
    tags: [],
    transactions: [],
    budgets: [],
    recurring: [],
    forecast: []
};
const call = {
    tool: FinanceChatToolEnum.ACCOUNT_BALANCES,
    input: { arguments: {} },
    direct: false,
    language: null,
    clock: new Date(2026, 11, 17, 23),
    question: 'Net worth?',
    baseCurrency: 'EUR',
    baseCurrencySymbol: '€',
    insight: null,
    result: {
        summary: [{ key: 'net_worth', value: '-€3.21' }],
        rows: [
            [
                { key: 'name', value: '€4.00' },
                { key: 'balance', value: '-€3.21' }
            ]
        ],
        resolvedPeriod: null,
        periods: [],
        resolvedNames: [],
        note: null,
        visual: null
    }
} satisfies FinanceToolObservationInterface;
const facts = {
    tool: call.tool,
    currency: 'EUR',
    asOf: '2026-12-17',
    resolvedPeriod: null,
    names: [],
    periods: [],
    net_worth_minor: -321,
    rows: [{ name: '€4.00', balance_minor: -321 }]
};

describe('finance engine shadow', () => {
    it.effect('checks the complete balance facts, scope, rows, rejection and unexpected keys', () =>
        Effect.sync(() => {
            const { request, expected } = prepareFinanceComparison(call, household);

            expect(request.context.clock).toMatch(/^2026-12-17T23:/u);
            expect(expected).toEqual(facts);
            expect(compareFinanceFacts(expected, facts, household)).toEqual([]);
            for (const [key, value] of Object.entries(facts)) {
                expect(compareFinanceFacts(expected, { ...facts, [key]: [value] }, household)).toEqual([key]);
            }
            expect(compareFinanceFacts(expected, { ...facts, 'private title': 1 }, household)).toEqual(['unexpected']);
            const rejected = prepareFinanceComparison({ ...call, result: FinanceToolRejectionEnum.INVALID_ARGUMENTS }, household);
            expect(rejected.expected).toEqual({ tool: call.tool, rejection: 'INVALID_ARGUMENTS', error: 'INVALID_ARGUMENTS' });
        })
    );

    it.effect('keeps sub-unit amounts precise when cents are hidden and preserves money-like names', () =>
        Effect.sync(() => {
            const observation = {
                ...call,
                result: {
                    ...call.result,
                    summary: [{ key: 'net_worth', value: '€0.50' }],
                    rows: [
                        [
                            { key: 'name', value: '€0.50' },
                            { key: 'balance', value: '€12' }
                        ]
                    ]
                }
            };
            const { expected } = prepareFinanceComparison(observation, { ...household, showCents: false });

            expect(expected['net_worth_minor']).toBe(50);
            expect(expected['rows']).toEqual([{ name: '€0.50', balance_minor: 1200 }]);
            expect(prepareFinanceComparison(observation, household).expected['rows']).toEqual([{ name: '€0.50', balance: '€12' }]);
        })
    );

    it.effect('parses a currency symbol literally', () =>
        Effect.sync(() => {
            const result = {
                ...call,
                result: {
                    ...call.result,
                    summary: [{ key: 'total', value: 'د.إ1,000.00' }],
                    rows: []
                }
            };
            expect(prepareFinanceComparison(result, { ...household, symbol: 'د.إ' }).expected['total_minor']).toBe(100000);
            expect(prepareFinanceComparison(result, { ...household, symbol: 'دXإ' }).expected['total_minor']).toBeUndefined();
        })
    );

    it.effect('compares signed changes, precise percentages and distinct notices across locales', () =>
        Effect.sync(() => {
            const expected = { insightText: 'Änderung', insightFacts: { outcome: 'CHANGE', incomeChange: -100, percent: 1.75 } };
            const locale = { ...household, locale: LanguageEnum.DE };

            expect(compareFinanceFacts(expected, { ...expected, insightText: 'Change' }, locale)).toEqual([]);
            for (const difference of [{ incomeChange: 100 }, { percent: 1.25 }]) {
                expect(
                    compareFinanceFacts(expected, { ...expected, insightFacts: { ...expected.insightFacts, ...difference } }, locale)
                ).toEqual(['insightFacts']);
            }
            expect(
                compareFinanceFacts(
                    { ...expected, insightFacts: { outcome: 'CLARIFY' } },
                    { ...expected, insightFacts: { outcome: 'INCOMPLETE' } },
                    locale
                )
            ).toEqual(['insightFacts']);
        })
    );

    it.effect('serializes snapshots and native comparisons across questions', () =>
        Effect.gen(function* () {
            const steps: string[] = [];
            const engine = yield* FinanceEngineService.make.pipe(
                Effect.provide([
                    Layer.succeed(FinanceEngineNative, () =>
                        Effect.gen(function* () {
                            yield* Effect.yieldNow;
                            steps.push('compare');

                            return '{}';
                        })
                    ),
                    Layer.succeed(FinanceHouseholdService, {
                        snapshot: () =>
                            Effect.sync(() => {
                                steps.push('snapshot');

                                return household;
                            })
                    })
                ])
            );

            yield* Effect.all([engine.compareTool(call), engine.compareTool({ ...call, question: 'Funds?' })], {
                concurrency: 'unbounded'
            });
            expect(steps).toEqual(['snapshot', 'compare', 'snapshot', 'compare']);
        }).pipe(Effect.provide(inertDbLayer))
    );

    it.effect('preserves a native failure for the app edge', () =>
        Effect.gen(function* () {
            const failure = NativeCallError.make({ cause: new Error('Unavailable') });
            const engine = yield* FinanceEngineService.make.pipe(
                Effect.provide([
                    Layer.succeed(FinanceEngineNative, () => Effect.fail(failure)),
                    Layer.succeed(FinanceHouseholdService, { snapshot: () => Effect.succeed(household) })
                ])
            );

            expect(yield* Effect.flip(engine.compareTool(call))).toBe(failure);
        }).pipe(Effect.provide(inertDbLayer))
    );
});
