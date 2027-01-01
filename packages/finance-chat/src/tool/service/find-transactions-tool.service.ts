import { DEFAULT_TRANSACTION_FILTER } from '@budgie/contracts';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Schema from 'effect/Schema';

import { isDefined, isNotEmptyString } from '@rnw-community/shared';

import { FinancePeriodSchema } from '../../engine/constant/finance-period-schema.constant';
import { FinanceChatToolEnum } from '../../engine/enum/finance-chat-tool.enum';
import { isPlainRecord } from '../../engine/type-guard/is-plain-record.type-guard';
import { FinanceSpendingQuery } from '../../query/service/finance-spending-query.service';
import {
    FINANCE_TOOL_ARGUMENT,
    FINANCE_TOOL_DESCRIPTION,
    FINANCE_TOOL_NOTE,
    FINANCE_TOOL_UNTITLED
} from '../constant/finance-tool-text.constant';
import { UNVALUED_ACCOUNTS_RESULT } from '../constant/unvalued-accounts-result.constant';
import { FinanceGroupByEnum } from '../enum/finance-group-by.enum';
import { formatFinanceDay } from '../utils/format-finance-day.util';
import { resolveFinancePeriod } from '../utils/resolve-finance-period.util';

import { FinanceToolContextService } from './finance-tool-context.service';

import type { FinanceToolDefinitionInterface } from '../../engine/interface/finance-tool-definition.interface';
import type { FinanceToolResultInterface } from '../../engine/interface/finance-tool-result.interface';

export class FindTransactionsTool extends Context.Service<FindTransactionsTool>()('@budgie/finance-chat/FindTransactionsTool', {
    make: Effect.gen(function* () {
        const spendingQuery = yield* FinanceSpendingQuery;
        const toolContextService = yield* FinanceToolContextService;
        const defaultLimit = 5;
        const buildNote = (shownCount: number, foundCount: number, limit: number): string | null => {
            if (shownCount === 0) {
                return FINANCE_TOOL_NOTE.NO_DATA;
            }

            return foundCount > limit ? FINANCE_TOOL_NOTE.MORE_MATCHES : null;
        };
        const argumentsSchema = Schema.Struct({
            query: Schema.optionalKey(Schema.String.check(Schema.isMinLength(1)).annotate({ description: FINANCE_TOOL_ARGUMENT.QUERY })),
            largest: Schema.optionalKey(Schema.Boolean.annotate({ description: FINANCE_TOOL_ARGUMENT.LARGEST })),
            period: FinancePeriodSchema,
            limit: Schema.optionalKey(
                Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 8 })).annotate({ description: FINANCE_TOOL_ARGUMENT.LIMIT })
            )
        }).check(
            Schema.makeFilter(
                args => (args.largest === true ? !isDefined(args.query) && !isDefined(args.limit) : isNotEmptyString(args.query?.trim())),
                { expected: 'a title query or largest=true without a query or limit' }
            )
        );

        return {
            name: FinanceChatToolEnum.FIND_TRANSACTIONS,
            description: FINANCE_TOOL_DESCRIPTION[FinanceChatToolEnum.FIND_TRANSACTIONS],
            parameters: argumentsSchema,
            run: Effect.fn('FindTransactionsTool.run')(function* (input: unknown) {
                const args = yield* Schema.decodeUnknownEffect(argumentsSchema, {
                    onExcessProperty: isPlainRecord(input) && input['largest'] === true ? 'error' : 'ignore'
                })(input);
                const context = yield* toolContextService.load();
                const period = resolveFinancePeriod(args.period, context.now);
                const date = { from: period.from, to: period.to };
                const filters = { ...DEFAULT_TRANSACTION_FILTER, date };
                const source = { summary: [], resolvedPeriod: period.label, periods: [date], resolvedNames: [], visual: null };

                if (!isDefined(args.query)) {
                    const purchase = yield* spendingQuery.largestPurchase(filters, context.instrumentId);

                    if (!isDefined(purchase)) {
                        return { ...source, rows: [], note: FINANCE_TOOL_NOTE.NO_DATA };
                    }

                    if (!purchase.isValued) {
                        return UNVALUED_ACCOUNTS_RESULT;
                    }

                    return {
                        ...source,
                        rows: [
                            [
                                { key: 'date', value: formatFinanceDay(purchase.operatedAt) },
                                { key: 'type', value: 'expense' },
                                {
                                    key: 'title',
                                    value: purchase.title.trim() || FINANCE_TOOL_UNTITLED[FinanceGroupByEnum.MERCHANT][context.language]
                                },
                                { key: 'amount', value: context.formatAmount(purchase.amount) }
                            ]
                        ],
                        note: null
                    };
                }

                const limit = args.limit ?? defaultLimit;
                const found = yield* spendingQuery.findTransactions({
                    filters,
                    titleQuery: args.query.trim(),
                    defaultInstrumentId: context.instrumentId,
                    language: context.language,
                    limit: limit + 1
                });
                const shown = found.slice(0, limit);
                const result: FinanceToolResultInterface = {
                    ...source,
                    rows: shown.map(transaction => [
                        { key: 'date', value: formatFinanceDay(transaction.operatedAt) },
                        { key: 'type', value: transaction.type.toLowerCase() },
                        { key: 'title', value: transaction.title },
                        {
                            key: 'amount',
                            value: context.formatAmount(transaction.amount, transaction.instrument.symbol, transaction.instrument.type)
                        },
                        ...(isDefined(transaction.baseAmount)
                            ? [{ key: 'inBase', value: context.formatAmount(transaction.baseAmount) }]
                            : [])
                    ]),
                    note: buildNote(shown.length, found.length, limit)
                };

                return result;
            })
        } satisfies FinanceToolDefinitionInterface;
    })
}) {
    static readonly layer = Layer.effect(FindTransactionsTool, FindTransactionsTool.make).pipe(
        Layer.provide(FinanceToolContextService.layer)
    );
}
