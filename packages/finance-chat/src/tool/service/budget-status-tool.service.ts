import { BudgetPaceStatusEnum, getInclusiveEnd } from '@budgie/budget';
import { BudgetKindEnum, CategoryRepository, LanguageEnum } from '@budgie/contracts';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Schema from 'effect/Schema';

import { isDefined, isEmptyArray, isNotEmptyArray, isNotEmptyString, isPositiveNumber } from '@rnw-community/shared';

import { FinanceChatToolEnum } from '../../engine/enum/finance-chat-tool.enum';
import { FinanceChatVisualKindEnum } from '../../engine/enum/finance-chat-visual-kind.enum';
import { makeFinanceToolDefinition } from '../../engine/utils/make-finance-tool-definition.util';
import { FinanceBudgetStatusQuery } from '../../query/service/finance-budget-status-query.service';
import {
    FINANCE_TOOL_ARGUMENT,
    FINANCE_TOOL_DESCRIPTION,
    FINANCE_TOOL_NOTE,
    FINANCE_TOOL_UNTITLED
} from '../constant/finance-tool-text.constant';
import { UNVALUED_ACCOUNTS_RESULT } from '../constant/unvalued-accounts-result.constant';
import { FinanceGroupByEnum } from '../enum/finance-group-by.enum';
import { buildUnresolvedNameResult } from '../utils/build-unresolved-name-result.util';
import { formatFinancePeriodLabel } from '../utils/format-finance-period-label.util';
import { matchesFinanceName } from '../utils/matches-finance-name.util';

import { FinanceToolContextService } from './finance-tool-context.service';

import type { FinanceToolResultInterface } from '../../engine/interface/finance-tool-result.interface';
import type { BudgetCategoryProjectionInterface, BudgetProjectionScopeInterface } from '@budgie/budget';

export class BudgetStatusTool extends Context.Service<BudgetStatusTool>()('@budgie/finance-chat/BudgetStatusTool', {
    make: Effect.gen(function* () {
        const budgetStatusQuery = yield* FinanceBudgetStatusQuery;
        const categoryRepository = yield* CategoryRepository;
        const toolContextService = yield* FinanceToolContextService;
        const otherTitle = {
            [LanguageEnum.EN]: 'Other',
            [LanguageEnum.UK]: 'Інше',
            [LanguageEnum.DE]: 'Sonstiges',
            [LanguageEnum.FR]: 'Autres',
            [LanguageEnum.ES]: 'Otros'
        } satisfies Record<LanguageEnum, string>;
        const maxCandidates = 3;
        const argumentsSchema = Schema.Struct({
            budget: Schema.optionalKey(Schema.String.annotate({ description: FINANCE_TOOL_ARGUMENT.BUDGET }))
        });
        const noBudgetResult: FinanceToolResultInterface = {
            summary: [],
            rows: [],
            resolvedPeriod: null,
            periods: [],
            resolvedNames: [],
            note: FINANCE_TOOL_NOTE.NO_BUDGET,
            visual: null
        };

        const findMain = Effect.fnUntraced(function* (now: Date) {
            const main = yield* budgetStatusQuery.main(now);

            return [main].filter(isDefined);
        });

        const findByName = Effect.fnUntraced(function* (searchText: string, now: Date) {
            const needle = searchText.toLowerCase();
            const statuses = yield* budgetStatusQuery.active(now);
            const exact = statuses.filter(status => status.budget.name.toLowerCase() === needle);

            return isNotEmptyArray(exact) ? exact : statuses.filter(status => status.budget.name.toLowerCase().includes(needle));
        });

        const buildScopeFields = (scope: BudgetProjectionScopeInterface, format: (amount: number) => string) => [
            { key: 'limit', value: format(scope.limit) },
            { key: 'spent', value: format(scope.spent) },
            ...(isPositiveNumber(scope.upcoming) ? [{ key: 'upcoming', value: format(scope.upcoming) }] : []),
            ...(isPositiveNumber(scope.reserved) ? [{ key: 'reserved', value: format(scope.reserved) }] : []),
            { key: 'left', value: format(scope.free) },
            ...(scope.status === BudgetPaceStatusEnum.AHEAD && isDefined(scope.projectedOver)
                ? [{ key: 'projected_over', value: format(scope.projectedOver) }]
                : [])
        ];

        const loadCategoryScopes = Effect.fnUntraced(function* (
            categories: readonly BudgetCategoryProjectionInterface[],
            language: LanguageEnum
        ) {
            if (isEmptyArray(categories)) {
                return [];
            }

            const titles = yield* categoryRepository.findByIdsLocalized(
                categories.map(({ categoryId }) => categoryId),
                language
            );
            const titleById = new Map(titles.map(({ id, title }) => [id, title]));
            const readUsedShare = ({ spent, limit }: BudgetProjectionScopeInterface): number =>
                isPositiveNumber(limit) ? spent / limit : 0;

            return [...categories]
                .sort((first, second) => readUsedShare(second) - readUsedShare(first))
                .map(scope => ({
                    title: titleById.get(scope.categoryId) ?? FINANCE_TOOL_UNTITLED[FinanceGroupByEnum.CATEGORY][language],
                    scope
                }));
        });

        const matchCategories = (
            categories: readonly { readonly title: string; readonly scope: BudgetCategoryProjectionInterface }[],
            searchText: string | undefined,
            isOtherName: boolean
        ) => {
            if (!isOtherName || !isNotEmptyString(searchText)) {
                return [];
            }

            const matches = categories.filter(({ title }) => matchesFinanceName(title, searchText));
            const exact = matches.filter(({ title }) => title.toLowerCase() === searchText.toLowerCase());

            return isNotEmptyArray(exact) ? exact : matches;
        };

        return makeFinanceToolDefinition(
            FinanceChatToolEnum.BUDGET_STATUS,
            FINANCE_TOOL_DESCRIPTION[FinanceChatToolEnum.BUDGET_STATUS],
            argumentsSchema,
            Effect.fn('BudgetStatusTool.run')(function* (args: typeof argumentsSchema.Type) {
                const context = yield* toolContextService.load();
                const searchText = args.budget?.trim();
                const namedStatuses = isNotEmptyString(searchText) ? yield* findByName(searchText, context.now) : [];
                const isOtherName = isNotEmptyString(searchText) && isEmptyArray(namedStatuses);
                const statuses = isNotEmptyArray(namedStatuses) ? namedStatuses : yield* findMain(context.now);

                if (isEmptyArray(statuses)) {
                    return noBudgetResult;
                }

                if (statuses.length > 1) {
                    return buildUnresolvedNameResult(statuses.slice(0, maxCandidates).map(status => status.budget.name));
                }

                const [{ budget, window, symbol, projection }] = statuses;
                const format = (amount: number) => context.formatAmount(amount, symbol);
                const categories = yield* loadCategoryScopes(projection.categories, context.language);
                const named = matchCategories(categories, searchText, isOtherName);

                if (isOtherName && isEmptyArray(named)) {
                    return { ...noBudgetResult, note: FINANCE_TOOL_NOTE.UNMATCHED_BUDGET };
                }

                if (named.length > 1) {
                    return buildUnresolvedNameResult(named.slice(0, maxCandidates).map(({ title }) => title));
                }

                const category = named.at(0);
                const unvaluedCategoryIds = projection.unvaluedCategoryIds ?? [];
                const missingRate = isDefined(category)
                    ? unvaluedCategoryIds.includes(category.scope.categoryId)
                    : isNotEmptyArray(unvaluedCategoryIds) || projection.hasIncomeRates === false;

                if (missingRate) {
                    return UNVALUED_ACCOUNTS_RESULT;
                }

                const hasCategoryLimits = isNotEmptyArray(projection.categories) || isPositiveNumber(budget.otherLimit);
                const showOther =
                    !isDefined(category) &&
                    hasCategoryLimits &&
                    (budget.kind === BudgetKindEnum.MAIN || isPositiveNumber(projection.other.limit));
                const scope = category?.scope ?? projection.overall;
                const shownScopes = isDefined(category) ? named : [{ title: budget.name, scope }, ...categories];
                const result: FinanceToolResultInterface = {
                    budgetPace: scope.status,
                    summary: [...buildScopeFields(scope, format), { key: 'can_spend_per_day', value: format(scope.safePerDay) }],
                    rows: isDefined(category)
                        ? []
                        : categories.map(({ title, scope: categoryScope }) => [
                              { key: 'category', value: title },
                              { key: 'pace', value: categoryScope.status },
                              ...buildScopeFields(categoryScope, format)
                          ]),
                    resolvedPeriod: formatFinancePeriodLabel(window.periodStart, getInclusiveEnd(window.nextPeriodStart)),
                    periods: [{ from: window.periodStart, to: getInclusiveEnd(window.nextPeriodStart) }],
                    resolvedNames: [budget.name, category?.title].filter(isDefined),
                    note: null,
                    visual: {
                        kind: FinanceChatVisualKindEnum.AMOUNTS,
                        symbol,
                        ...(budget.instrumentId === context.instrumentId && { currencyCode: context.currencyCode }),
                        ...(showOther && {
                            other: { title: otherTitle[context.language], amount: projection.other.spent, limit: projection.other.limit }
                        }),
                        rows: shownScopes.map(item => ({ title: item.title, amount: item.scope.spent, limit: item.scope.limit }))
                    }
                };

                return result;
            })
        );
    })
}) {
    static readonly layer = Layer.effect(BudgetStatusTool, BudgetStatusTool.make).pipe(
        Layer.provide([FinanceToolContextService.layer, CategoryRepository.layer])
    );
}
