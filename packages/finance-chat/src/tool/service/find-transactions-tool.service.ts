import { DEFAULT_TRANSACTION_FILTER } from '@budgie/contracts';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Schema from 'effect/Schema';

import { isDefined } from '@rnw-community/shared';

import { FinancePeriodSchema } from '../../engine/constant/finance-period-schema.constant';
import { FinanceChatToolEnum } from '../../engine/enum/finance-chat-tool.enum';
import { makeFinanceToolDefinition } from '../../engine/utils/make-finance-tool-definition.util';
import { FinanceSpendingQuery } from '../../query/service/finance-spending-query.service';
import {
    FINANCE_TOOL_ARGUMENT,
    FINANCE_TOOL_DESCRIPTION,
    FINANCE_TOOL_NOTE,
    FINANCE_TOOL_UNTITLED
} from '../constant/finance-tool-text.constant';
import { FinanceGroupByEnum } from '../enum/finance-group-by.enum';
import { formatFinanceDay } from '../utils/format-finance-day.util';
import { resolveFinancePeriod } from '../utils/resolve-finance-period.util';

import { FinanceToolContextService } from './finance-tool-context.service';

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
            query: Schema.String.check(Schema.isMinLength(1)).annotate({ description: FINANCE_TOOL_ARGUMENT.QUERY }),
            period: FinancePeriodSchema,
            limit: Schema.optionalKey(
                Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 8 })).annotate({ description: FINANCE_TOOL_ARGUMENT.LIMIT })
            )
        });

        return makeFinanceToolDefinition(
            FinanceChatToolEnum.FIND_TRANSACTIONS,
            FINANCE_TOOL_DESCRIPTION[FinanceChatToolEnum.FIND_TRANSACTIONS],
            argumentsSchema,
            Effect.fn('FindTransactionsTool.run')(function* (args: typeof argumentsSchema.Type) {
                const context = yield* toolContextService.load();
                const period = resolveFinancePeriod(args.period, context.now);
                const limit = args.limit ?? defaultLimit;
                const found = yield* spendingQuery.findTransactions({
                    filters: { ...DEFAULT_TRANSACTION_FILTER, date: { from: period.from, to: period.to } },
                    titleQuery: args.query.trim(),
                    defaultInstrumentId: context.instrumentId,
                    language: context.language,
                    limit: limit + 1
                });
                const shown = found.slice(0, limit);
                const result: FinanceToolResultInterface = {
                    summary: [],
                    rows: shown.map(transaction => [
                        { key: 'date', value: formatFinanceDay(transaction.operatedAt) },
                        { key: 'type', value: transaction.type.toLowerCase() },
                        { key: 'title', value: transaction.title },
                        {
                            key: 'category',
                            value: transaction.categoryTitle ?? FINANCE_TOOL_UNTITLED[FinanceGroupByEnum.CATEGORY][context.language]
                        },
                        {
                            key: 'amount',
                            value: context.formatAmount(transaction.amount, transaction.instrument.symbol, transaction.instrument.type)
                        },
                        ...(isDefined(transaction.baseAmount)
                            ? [{ key: 'inBase', value: context.formatAmount(transaction.baseAmount) }]
                            : [])
                    ]),
                    resolvedPeriod: period.label,
                    periods: [{ from: period.from, to: period.to }],
                    resolvedNames: [],
                    note: buildNote(shown.length, found.length, limit),
                    visual: null
                };

                return result;
            })
        );
    })
}) {
    static readonly layer = Layer.effect(FindTransactionsTool, FindTransactionsTool.make).pipe(
        Layer.provide(FinanceToolContextService.layer)
    );
}
