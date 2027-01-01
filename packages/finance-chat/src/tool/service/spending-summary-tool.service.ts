import { DEFAULT_TRANSACTION_FILTER, LanguageEnum, SpendingKindEnum } from '@budgie/contracts';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Schema from 'effect/Schema';

import { isDefined, isEmptyArray, isNotEmptyArray, isNotEmptyString, isPositiveNumber } from '@rnw-community/shared';

import { FinancePeriodSchema } from '../../engine/constant/finance-period-schema.constant';
import { FinanceChatToolEnum } from '../../engine/enum/finance-chat-tool.enum';
import { FinanceChatVisualKindEnum } from '../../engine/enum/finance-chat-visual-kind.enum';
import { FinancePeriodEnum } from '../../engine/enum/finance-period.enum';
import { makeFinanceToolDefinition } from '../../engine/utils/make-finance-tool-definition.util';
import { FinanceSpendingQuery } from '../../query/service/finance-spending-query.service';
import {
    FINANCE_TOOL_ARGUMENT,
    FINANCE_TOOL_DESCRIPTION,
    FINANCE_TOOL_NOTE,
    FINANCE_TOOL_UNTITLED
} from '../constant/finance-tool-text.constant';
import { SpendingKindArgumentSchema } from '../constant/spending-kind-argument-schema.constant';
import { FinanceGroupByEnum } from '../enum/finance-group-by.enum';
import { UNVALUED_ACCOUNTS_RESULT } from '../constant/unvalued-accounts-result.constant';
import { buildUnmatchedFilterResult } from '../utils/build-unmatched-filter-result.util';
import { formatFinanceCategoryShare } from '../utils/format-finance-category-share.util';
import { matchesFinanceName } from '../utils/matches-finance-name.util';
import { resolveFinancePeriod } from '../utils/resolve-finance-period.util';

import { FinanceNameResolverService } from './finance-name-resolver.service';
import { FinanceToolContextService } from './finance-tool-context.service';

import type { FinanceToolResultInterface } from '../../engine/interface/finance-tool-result.interface';
import type { FinanceToolContextInterface } from '../interface/finance-tool-context.interface';
import type { Db, DbError, SpendingGroupInterface, TransactionFilterInterface } from '@budgie/contracts';

export class SpendingSummaryTool extends Context.Service<SpendingSummaryTool>()('@budgie/finance-chat/SpendingSummaryTool', {
    make: Effect.gen(function* () {
        const spendingQuery = yield* FinanceSpendingQuery;
        const toolContextService = yield* FinanceToolContextService;
        const nameResolverService = yield* FinanceNameResolverService;
        const argumentsSchema = Schema.Struct({
            period: FinancePeriodSchema,
            groupBy: Schema.optionalKey(Schema.Enum(FinanceGroupByEnum).annotate({ description: FINANCE_TOOL_ARGUMENT.GROUP_BY })),
            kind: SpendingKindArgumentSchema,
            filter: Schema.optionalKey(Schema.String.annotate({ description: FINANCE_TOOL_ARGUMENT.SPENDING_FILTER }))
        });

        const topCategoryShare = (args: typeof argumentsSchema.Type, groups: readonly SpendingGroupInterface[], total: number) => {
            const largest = groups.at(0);

            if (
                args.period !== FinancePeriodEnum.THIS_MONTH ||
                (args.kind ?? SpendingKindEnum.EXPENSE) !== SpendingKindEnum.EXPENSE ||
                (args.groupBy ?? FinanceGroupByEnum.CATEGORY) !== FinanceGroupByEnum.CATEGORY ||
                isNotEmptyString(args.filter?.trim()) ||
                !isDefined(largest) ||
                !isPositiveNumber(total) ||
                !isPositiveNumber(largest.amount) ||
                largest.amount > total
            ) {
                return null;
            }

            return largest.amount / total;
        };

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

        const loadFilteredMerchants = (
            kind: SpendingKindEnum,
            filters: TransactionFilterInterface,
            context: FinanceToolContextInterface,
            searchText: string | null | undefined
        ): Effect.Effect<readonly SpendingGroupInterface[], DbError, Db> =>
            isNotEmptyString(searchText)
                ? loadGroups[FinanceGroupByEnum.MERCHANT](kind, filters, context).pipe(
                      Effect.map(merchants =>
                          merchants.filter(group => isDefined(group.title) && matchesFinanceName(group.title, searchText))
                      )
                  )
                : Effect.succeed([]);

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
                const periodFilters: TransactionFilterInterface = {
                    ...DEFAULT_TRANSACTION_FILTER,
                    date: { from: period.from, to: period.to }
                };
                const outcome = yield* nameResolverService.resolveFilters(
                    isMerchantGrouping ? null : (filterText ?? null),
                    periodFilters,
                    context.language
                );

                if (!outcome.isResolved) {
                    return { ...outcome.result, resolvedPeriod: period.label, periods: [{ from: period.from, to: period.to }] };
                }

                const merchantText = isMerchantGrouping ? filterText : outcome.unmatchedName;
                const isMerchantFilter = isNotEmptyString(merchantText);
                const [primaryGroups, totals] = yield* Effect.all(
                    [
                        isMerchantFilter
                            ? loadFilteredMerchants(kind, outcome.filters, context, merchantText)
                            : loadGroups[groupBy](kind, outcome.filters, context),
                        spendingQuery.checkedTotals(outcome.filters, context.instrumentId)
                    ],
                    { concurrency: 'unbounded' }
                );
                const isExpense = kind === SpendingKindEnum.EXPENSE;

                if (!(isExpense ? totals.expenseComplete : totals.incomeComplete)) {
                    return UNVALUED_ACCOUNTS_RESULT;
                }

                if (isMerchantFilter && isEmptyArray(primaryGroups)) {
                    return buildUnmatchedFilterResult(period);
                }

                const shouldFallbackToMerchant =
                    !isMerchantFilter && isNotEmptyArray(outcome.filters.categoryIds) && isEmptyArray(primaryGroups);
                const fallbackMerchants = shouldFallbackToMerchant
                    ? yield* loadFilteredMerchants(kind, periodFilters, context, filterText)
                    : [];

                if (shouldFallbackToMerchant) {
                    const periodTotals = yield* spendingQuery.checkedTotals(periodFilters, context.instrumentId);

                    if (!(isExpense ? periodTotals.expenseComplete : periodTotals.incomeComplete)) {
                        return UNVALUED_ACCOUNTS_RESULT;
                    }
                }

                const isFallbackMerchant = isNotEmptyArray(fallbackMerchants);
                const useMerchantGroups = isMerchantFilter || isFallbackMerchant;
                const groups = isFallbackMerchant ? fallbackMerchants : primaryGroups;
                const shownGroupBy = useMerchantGroups ? FinanceGroupByEnum.MERCHANT : groupBy;
                const keptTotal = groups.reduce((sum, group) => sum + group.amount, 0);
                const kindTotal = isExpense ? totals.expense : totals.income;
                const sortedGroups = [...groups]
                    .sort((first, second) => second.amount - first.amount)
                    .map(group => {
                        const title = group.title?.trim();

                        return { ...group, title: isNotEmptyString(title) ? title : FINANCE_TOOL_UNTITLED[shownGroupBy][context.language] };
                    });
                const share = topCategoryShare(args, sortedGroups, kindTotal);
                const matchedMerchant = sortedGroups.length === 1 ? sortedGroups[0].title : null;
                const result: FinanceToolResultInterface = {
                    ...(isDefined(share) && { topCategoryShare: share }),
                    summary: [
                        { key: 'kind', value: kind.toLowerCase() },
                        ...(useMerchantGroups ? [{ key: 'group_by', value: FinanceGroupByEnum.MERCHANT }] : []),
                        { key: 'total', value: context.formatAmount(useMerchantGroups ? keptTotal : kindTotal) },
                        ...(isDefined(share) ? [{ key: 'top_category_share', value: formatFinanceCategoryShare(share, LanguageEnum.EN) }] : [])
                    ],
                    rows: sortedGroups.map(group => [
                        { key: 'name', value: group.title },
                        { key: 'amount', value: context.formatAmount(group.amount) },
                        { key: 'count', value: String(group.transactionCount) }
                    ]),
                    resolvedPeriod: period.label,
                    periods: [{ from: period.from, to: period.to }],
                    resolvedNames: [useMerchantGroups ? matchedMerchant : outcome.name].filter(isDefined),
                    note: isNotEmptyArray(groups) ? null : FINANCE_TOOL_NOTE.NO_DATA,
                    visual:
                        sortedGroups.length > 1
                            ? {
                                  kind: FinanceChatVisualKindEnum.AMOUNTS,
                                  symbol: context.symbol,
                                  rows: sortedGroups.map(group => ({ title: group.title, amount: group.amount, limit: null }))
                              }
                            : null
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
