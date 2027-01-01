import { DEFAULT_TRANSACTION_FILTER, SpendingKindEnum } from '@budgie/contracts';
import { endOfMonth } from 'date-fns/endOfMonth';
import { isSameDay } from 'date-fns/isSameDay';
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
import { UNVALUED_ACCOUNTS_RESULT } from '../constant/unvalued-accounts-result.constant';
import { FinanceGroupByEnum } from '../enum/finance-group-by.enum';
import { buildUnmatchedFilterResult } from '../utils/build-unmatched-filter-result.util';
import { formatFinanceDay } from '../utils/format-finance-day.util';
import { matchesFinanceName } from '../utils/matches-finance-name.util';
import { resolveFinancePeriod } from '../utils/resolve-finance-period.util';

import { FinanceNameResolverService } from './finance-name-resolver.service';
import { FinanceToolContextService } from './finance-tool-context.service';

import type { FinanceToolResultInterface } from '../../engine/interface/finance-tool-result.interface';
import type { FinanceToolContextInterface } from '../interface/finance-tool-context.interface';
import type { ResolvedFinancePeriodInterface } from '../interface/resolved-finance-period.interface';
import type { FinanceFilterOutcome } from '../type/finance-filter-outcome.type';
import type { Db, DbError, SpendingGroupInterface, SpendingMerchantGroupInterface, TransactionFilterInterface } from '@budgie/contracts';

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
            [FinanceGroupByEnum.ACCOUNT]: (kind, filters, context) => spendingQuery.byAccount(kind, filters, context.instrumentId),
            [FinanceGroupByEnum.TAG]: (kind, filters, context) => spendingQuery.byTag(kind, filters, context.instrumentId)
        } satisfies Record<
            Exclude<FinanceGroupByEnum, FinanceGroupByEnum.MERCHANT>,
            (
                kind: SpendingKindEnum,
                filters: TransactionFilterInterface,
                context: FinanceToolContextInterface
            ) => Effect.Effect<readonly SpendingGroupInterface[], DbError, Db>
        >;

        const loadMerchants = Effect.fnUntraced(function* (
            args: typeof argumentsSchema.Type,
            periodFilters: TransactionFilterInterface,
            context: FinanceToolContextInterface
        ) {
            const kind = args.kind ?? SpendingKindEnum.EXPENSE;
            const merchants = yield* spendingQuery.byMerchant(kind, periodFilters, context.instrumentId);
            const needle = args.filter?.trim().toLocaleLowerCase();
            const allowStems = args.groupBy !== FinanceGroupByEnum.MERCHANT || /\p{Script=Cyrillic}/u.test(needle ?? '');
            const exact = isNotEmptyString(needle) ? merchants.find(group => group.title?.toLocaleLowerCase() === needle) : null;
            const groups = isDefined(exact)
                ? [exact]
                : merchants.filter(group => {
                      if (!isNotEmptyString(needle)) {
                          return group.amount !== 0 || !group.isValued;
                      }

                      return allowStems
                          ? isDefined(group.title) && matchesFinanceName(group.title, needle)
                          : group.title?.toLocaleLowerCase().includes(needle);
                  });

            return { isExact: isDefined(exact), groups };
        });

        const merchantBreakdown = (
            args: typeof argumentsSchema.Type,
            filters: TransactionFilterInterface,
            groups: readonly SpendingMerchantGroupInterface[]
        ) => ({
            isResolved: true as const,
            groups,
            kind: args.kind ?? SpendingKindEnum.EXPENSE,
            groupBy: FinanceGroupByEnum.MERCHANT,
            name: groups.length === 1 && isNotEmptyString(args.filter?.trim()) ? groups[0].title : null,
            filters,
            total: groups.every(group => group.isValued) ? groups.reduce((sum, group) => sum + group.amount, 0) : null
        });

        const merchantsMatchingWordStart = (
            outcome: FinanceFilterOutcome,
            groups: readonly SpendingMerchantGroupInterface[],
            needle: string,
            explicit: boolean
        ) => {
            if (!outcome.isResolved || !isNotEmptyArray(outcome.filters.categoryIds) || !isNotEmptyString(outcome.name)) {
                return null;
            }

            const category = outcome.name.toLowerCase();
            const startsWord = (title: string) => title.split(/[^\p{L}\p{N}]+/u).some(word => word.startsWith(needle));
            const explicitLatinWord = explicit && /^\p{Script=Latin}+$/u.test(needle);

            if (startsWord(category) || (!category.includes(needle) && !explicitLatinWord)) {
                return null;
            }

            const matches = groups.filter(group => isNotEmptyString(group.title) && startsWord(group.title.toLowerCase()));

            return explicitLatinWord || isNotEmptyArray(matches) ? matches : null;
        };

        const loadBreakdown = Effect.fnUntraced(function* (
            args: typeof argumentsSchema.Type,
            context: FinanceToolContextInterface,
            period: ResolvedFinancePeriodInterface
        ) {
            const kind = args.kind ?? SpendingKindEnum.EXPENSE;
            const filter = args.filter?.trim();
            const periodFilters = { ...DEFAULT_TRANSACTION_FILTER, date: { from: period.from, to: period.to } };

            const explicitMerchants =
                args.groupBy === FinanceGroupByEnum.MERCHANT ? yield* loadMerchants(args, periodFilters, context) : null;

            if (isDefined(explicitMerchants) && (explicitMerchants.isExact || !isNotEmptyString(filter))) {
                return merchantBreakdown(args, periodFilters, explicitMerchants.groups);
            }

            const outcome = yield* nameResolverService.resolveFilters(filter ?? null, periodFilters, context.language);

            if (isNotEmptyString(filter) && !outcome.isExact) {
                const merchants = explicitMerchants ?? (yield* loadMerchants(args, periodFilters, context));

                if (merchants.isExact || (outcome.isResolved && isNotEmptyString(outcome.unmatchedName))) {
                    return merchantBreakdown(args, periodFilters, merchants.groups);
                }

                const preferred = merchantsMatchingWordStart(outcome, merchants.groups, filter.toLowerCase(), isDefined(explicitMerchants));

                if (isDefined(preferred)) {
                    return merchantBreakdown(args, periodFilters, preferred);
                }
            }

            if (!outcome.isResolved) {
                return {
                    isResolved: false as const,
                    result: { ...outcome.result, resolvedPeriod: period.label, periods: [periodFilters.date] }
                };
            }

            if (isDefined(explicitMerchants) && !isNotEmptyArray(outcome.filters.categoryIds)) {
                return merchantBreakdown(args, periodFilters, explicitMerchants.groups);
            }

            const groupBy =
                args.groupBy === FinanceGroupByEnum.MERCHANT ? FinanceGroupByEnum.CATEGORY : (args.groupBy ?? FinanceGroupByEnum.CATEGORY);
            const [groups, totals] = yield* Effect.all(
                [loadGroups[groupBy](kind, outcome.filters, context), spendingQuery.checkedTotals(outcome.filters, context.instrumentId)],
                { concurrency: 'unbounded' }
            );
            const { amount, isComplete } =
                kind === SpendingKindEnum.EXPENSE
                    ? { amount: totals.expense, isComplete: totals.expenseComplete }
                    : { amount: totals.income, isComplete: totals.incomeComplete };

            return {
                isResolved: true as const,
                groups,
                kind,
                groupBy,
                name: outcome.name,
                filters: outcome.filters,
                total: isComplete ? amount : null
            };
        });

        return makeFinanceToolDefinition(
            FinanceChatToolEnum.SPENDING_SUMMARY,
            FINANCE_TOOL_DESCRIPTION[FinanceChatToolEnum.SPENDING_SUMMARY],
            argumentsSchema,
            Effect.fn('SpendingSummaryTool.run')(function* (args: typeof argumentsSchema.Type) {
                const context = yield* toolContextService.load();
                const period = resolveFinancePeriod(args.period, context.now);
                const breakdown = yield* loadBreakdown(args, context, period);

                if (!breakdown.isResolved) {
                    return breakdown.result;
                }

                const { groups, kind, groupBy, name: filter, filters, total } = breakdown;

                if (!isDefined(total)) {
                    return UNVALUED_ACCOUNTS_RESULT;
                }

                const useMerchantGroups = groupBy === FinanceGroupByEnum.MERCHANT && isNotEmptyString(args.filter?.trim());

                if (useMerchantGroups && isEmptyArray(groups)) {
                    return buildUnmatchedFilterResult(period);
                }

                const sortedGroups = [...groups]
                    .sort((first, second) => second.amount - first.amount)
                    .map(group => {
                        const title = group.title?.trim();

                        return { ...group, title: isNotEmptyString(title) ? title : FINANCE_TOOL_UNTITLED[groupBy][context.language] };
                    });
                const share = topCategoryShare(args, sortedGroups, total);
                const singleMonth = period.from.getDate() === 1 && isSameDay(period.to, endOfMonth(period.from));
                const result: FinanceToolResultInterface = {
                    ...(singleMonth &&
                        (!isNotEmptyString(args.filter?.trim()) || isNotEmptyString(filter)) && {
                            spendingScope: {
                                monthStart: formatFinanceDay(period.from),
                                kind,
                                groupBy,
                                filter,
                                categoryId: filters.categoryIds?.at(0) ?? null,
                                accountId: filters.accountIds?.at(0) ?? null,
                                tagId: filters.tagIds?.at(0) ?? null
                            }
                        }),
                    ...(isDefined(share) && { topCategoryShare: share }),
                    summary: [
                        { key: 'kind', value: kind.toLowerCase() },
                        ...(useMerchantGroups ? [{ key: 'group_by', value: FinanceGroupByEnum.MERCHANT }] : []),
                        { key: 'total', value: context.formatAmount(total) }
                    ],
                    rows: sortedGroups.map(group => [
                        { key: 'name', value: group.title },
                        { key: 'amount', value: context.formatAmount(group.amount) }
                    ]),
                    resolvedPeriod: period.label,
                    periods: [{ from: period.from, to: period.to }],
                    resolvedNames: [filter].filter(isDefined),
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
