import { DEFAULT_TRANSACTION_FILTER } from '@budgie/contracts';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Schema from 'effect/Schema';

import { isDefined, isNotEmptyArray, isNotEmptyString } from '@rnw-community/shared';

import { FinancePeriodSchema } from '../../engine/constant/finance-period-schema.constant';
import { FinanceChatToolEnum } from '../../engine/enum/finance-chat-tool.enum';
import { makeFinanceToolDefinition } from '../../engine/utils/make-finance-tool-definition.util';
import { SpendingKindEnum } from '../../query/enum/spending-kind.enum';
import { FinanceSpendingQuery } from '../../query/service/finance-spending-query.service';
import {
    FINANCE_TOOL_ARGUMENT,
    FINANCE_TOOL_DESCRIPTION,
    FINANCE_TOOL_NOTE,
    FINANCE_TOOL_UNTITLED
} from '../constant/finance-tool-text.constant';
import { FinanceGroupByEnum } from '../enum/finance-group-by.enum';
import { resolveFinancePeriod } from '../utils/resolve-finance-period.util';

import { FinanceNameResolverService } from './finance-name-resolver.service';
import { FinanceToolContextService } from './finance-tool-context.service';

import type { FinanceToolResultInterface } from '../../engine/interface/finance-tool-result.interface';
import type { SpendingGroupInterface } from '../../query/interface/spending-group.interface';
import type { FinanceToolContextInterface } from '../interface/finance-tool-context.interface';
import type { Db, DbError, TransactionFilterInterface } from '@budgie/contracts';

export class SpendingSummaryTool extends Context.Service<SpendingSummaryTool>()('@budgie/finance-chat/SpendingSummaryTool', {
    make: Effect.gen(function* () {
        const spendingQuery = yield* FinanceSpendingQuery;
        const toolContextService = yield* FinanceToolContextService;
        const nameResolverService = yield* FinanceNameResolverService;
        const argumentsSchema = Schema.Struct({
            period: FinancePeriodSchema,
            groupBy: Schema.optionalKey(Schema.Enum(FinanceGroupByEnum).annotate({ description: FINANCE_TOOL_ARGUMENT.GROUP_BY })),
            kind: Schema.optionalKey(Schema.Enum(SpendingKindEnum).annotate({ description: FINANCE_TOOL_ARGUMENT.KIND })),
            filter: Schema.optionalKey(Schema.String.annotate({ description: FINANCE_TOOL_ARGUMENT.SPENDING_FILTER }))
        });

        const loadGroups = {
            [FinanceGroupByEnum.CATEGORY]: (kind, filters, context) =>
                spendingQuery.byCategory(kind, filters, context.instrumentId, context.language),
            [FinanceGroupByEnum.MERCHANT]: (kind, filters, context) => spendingQuery.byMerchant(kind, filters, context.instrumentId),
            [FinanceGroupByEnum.ACCOUNT]: (kind, filters, context) => spendingQuery.byAccount(kind, filters, context.instrumentId),
            [FinanceGroupByEnum.TAG]: (kind, filters, context) => spendingQuery.byTag(kind, filters, context.instrumentId)
        } satisfies Record<
            FinanceGroupByEnum,
            (
                kind: SpendingKindEnum,
                filters: TransactionFilterInterface,
                context: FinanceToolContextInterface
            ) => Effect.Effect<readonly SpendingGroupInterface[], DbError, Db>
        >;

        const filterMerchants = (groups: readonly SpendingGroupInterface[], needle: string) =>
            groups.filter(group => isDefined(group.title) && group.title.toLowerCase().includes(needle));

        return makeFinanceToolDefinition(
            FinanceChatToolEnum.SPENDING_SUMMARY,
            FINANCE_TOOL_DESCRIPTION[FinanceChatToolEnum.SPENDING_SUMMARY],
            argumentsSchema,
            Effect.fn('SpendingSummaryTool.run')(function* (args: typeof argumentsSchema.Type) {
                const context = yield* toolContextService.load();
                const period = resolveFinancePeriod(args.period, context.now);
                const groupBy = args.groupBy ?? FinanceGroupByEnum.CATEGORY;
                const kind = args.kind ?? SpendingKindEnum.EXPENSE;
                const filterText = args.filter?.trim();
                const isMerchantGrouping = groupBy === FinanceGroupByEnum.MERCHANT;
                const outcome = yield* nameResolverService.resolveFilters(
                    isMerchantGrouping ? null : (filterText ?? null),
                    { ...DEFAULT_TRANSACTION_FILTER, date: { from: period.from, to: period.to } },
                    context.language
                );

                if (!outcome.isResolved) {
                    return { ...outcome.result, resolvedPeriod: period.label, periods: [{ from: period.from, to: period.to }] };
                }

                const merchantText = isMerchantGrouping ? filterText : outcome.unmatchedName;
                const merchantMatches = isNotEmptyString(merchantText)
                    ? yield* loadGroups[FinanceGroupByEnum.MERCHANT](kind, outcome.filters, context).pipe(
                          Effect.map(merchants => filterMerchants(merchants, merchantText.toLowerCase()))
                      )
                    : [];
                const isMerchantFilter = isNotEmptyString(merchantText) && (isMerchantGrouping || isNotEmptyArray(merchantMatches));
                const shownGroupBy = isMerchantFilter ? FinanceGroupByEnum.MERCHANT : groupBy;
                const [groups, totals] = yield* Effect.all(
                    [
                        isMerchantFilter ? Effect.succeed(merchantMatches) : loadGroups[groupBy](kind, outcome.filters, context),
                        spendingQuery.totals(outcome.filters, context.instrumentId)
                    ],
                    { concurrency: 'unbounded' }
                );
                const keptTotal = groups.reduce((sum, group) => sum + group.amount, 0);
                const kindTotal = kind === SpendingKindEnum.EXPENSE ? totals.expense : totals.income;
                const unmatchedName = isMerchantFilter ? null : outcome.unmatchedName;
                const unmatchedNote = isDefined(unmatchedName) ? FINANCE_TOOL_NOTE.UNMATCHED_FILTER : null;
                const result: FinanceToolResultInterface = {
                    summary: [
                        { key: 'kind', value: kind.toLowerCase() },
                        { key: 'total', value: context.formatAmount(isMerchantFilter ? keptTotal : kindTotal) },
                        ...(isDefined(unmatchedName)
                            ? [
                                  {
                                      key: 'filter',
                                      value: `no match for "${unmatchedName}", showing all ${kind === SpendingKindEnum.EXPENSE ? 'spending' : 'income'}`
                                  }
                              ]
                            : [])
                    ],
                    rows: [...groups]
                        .sort((first, second) => second.amount - first.amount)
                        .map(group => [
                            { key: 'name', value: group.title ?? FINANCE_TOOL_UNTITLED[shownGroupBy] },
                            { key: 'amount', value: context.formatAmount(group.amount) },
                            { key: 'count', value: String(group.transactionCount) }
                        ]),
                    resolvedPeriod: period.label,
                    periods: [{ from: period.from, to: period.to }],
                    resolvedNames: [outcome.name, isMerchantFilter ? merchantText : null].filter(isDefined),
                    note: isNotEmptyArray(groups) ? unmatchedNote : FINANCE_TOOL_NOTE.NO_DATA
                };

                return result;
            })
        );
    })
}) {
    static readonly layer = Layer.effect(SpendingSummaryTool, SpendingSummaryTool.make).pipe(
        Layer.provide([FinanceToolContextService.layer, FinanceNameResolverService.layer])
    );
}
