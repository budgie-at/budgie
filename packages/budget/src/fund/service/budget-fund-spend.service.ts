import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { isDefined, isEmptyArray, isPositiveNumber } from '@rnw-community/shared';

import { BudgetRepository } from '../../query/repository/budget.repository';
import { toBudgetCurrencyEntries } from '../../spent/utils/to-budget-currency-entries.util';
import { BudgetSinkingFundRepository } from '../repository/budget-sinking-fund.repository';
import { applyFundDraws } from '../utils/apply-fund-draws.util';
import { computeFundDueWindow } from '../utils/compute-fund-due-window.util';
import { matchFundSpend } from '../utils/match-fund-spend.util';

import type { BudgetPeriodWindowInterface } from '../../period/interface/budget-period-window.interface';
import type { BudgetFundMatchInterface } from '../interface/budget-fund-match.interface';
import type { BudgetEntityInterface } from '@budgie/contracts';

export class BudgetFundSpendService extends Context.Service<BudgetFundSpendService>()('@budgie/budget/BudgetFundSpendService', {
    make: Effect.gen(function* () {
        const budgetRepository = yield* BudgetRepository;
        const budgetSinkingFundRepository = yield* BudgetSinkingFundRepository;

        const mergeWindows = (windows: readonly BudgetPeriodWindowInterface[]): BudgetPeriodWindowInterface[] => {
            const sorted = [...windows].sort(
                (first, second) =>
                    first.periodStart.getTime() - second.periodStart.getTime() ||
                    first.nextPeriodStart.getTime() - second.nextPeriodStart.getTime()
            );
            const merged: BudgetPeriodWindowInterface[] = [];

            for (const window of sorted) {
                const last = merged.at(-1);

                if (!isDefined(last) || window.periodStart.getTime() > last.nextPeriodStart.getTime()) {
                    merged.push({ periodStart: window.periodStart, nextPeriodStart: window.nextPeriodStart });
                } else if (window.nextPeriodStart.getTime() > last.nextPeriodStart.getTime()) {
                    merged[merged.length - 1] = { periodStart: last.periodStart, nextPeriodStart: window.nextPeriodStart };
                }
            }

            return merged;
        };

        const findSpentWithDrawsAgainst = Effect.fn('BudgetFundSpendService.findSpentWithDrawsAgainst')(function* (
            budget: Pick<BudgetEntityInterface, 'id' | 'instrumentId'>,
            funds: readonly BudgetFundMatchInterface[],
            periodStart: Date,
            nextPeriodStart: Date
        ) {
            const fundWindows = funds.map(fund => ({ ...computeFundDueWindow(fund.dueAt), fund }));
            const intervals = mergeWindows([{ periodStart, nextPeriodStart }, ...fundWindows]);
            const intervalRows = yield* Effect.forEach(
                intervals,
                interval =>
                    budgetRepository.findBudgetSpentEntries(interval.periodStart, interval.nextPeriodStart, budget.instrumentId, budget.id),
                { concurrency: 'unbounded' }
            );
            const seenEntryIds = new Set<number>();
            const rangeRows = intervalRows.flat().filter(row => {
                if (seenEntryIds.has(row.entryId)) {
                    return false;
                }

                seenEntryIds.add(row.entryId);

                return true;
            });
            const rangeEntries = toBudgetCurrencyEntries(rangeRows, budget.instrumentId);
            const entries = rangeEntries.filter(
                entry => entry.operatedAt.getTime() >= periodStart.getTime() && entry.operatedAt.getTime() < nextPeriodStart.getTime()
            );

            if (isEmptyArray(funds)) {
                return {
                    entries,
                    draws: [],
                    unvaluedCategoryIds: rangeRows.filter(row => !row.hasRate).map(row => row.categoryId)
                };
            }

            const periodEntryIds = new Set(entries.map(entry => entry.entryId));
            const unvaluedCategoryIds = rangeRows
                .filter(row => {
                    if (row.hasRate || row.operatedAt >= nextPeriodStart) {
                        return false;
                    }

                    return (
                        periodEntryIds.has(row.entryId) ||
                        fundWindows.some(
                            window =>
                                isPositiveNumber(window.fund.fundedAmount) &&
                                window.fund.categoryId === row.categoryId &&
                                row.operatedAt >= window.periodStart &&
                                entries.some(entry => entry.categoryId === row.categoryId && entry.operatedAt < window.nextPeriodStart)
                        )
                    );
                })
                .map(row => row.categoryId);
            const draws = matchFundSpend(
                toBudgetCurrencyEntries(
                    rangeRows.filter(row => row.hasRate),
                    budget.instrumentId
                ),
                funds
            ).filter(draw => periodEntryIds.has(draw.entryId));

            return { entries, draws, unvaluedCategoryIds };
        });

        const findSpentWithDraws = Effect.fn('BudgetFundSpendService.findSpentWithDraws')(function* (
            budget: Pick<BudgetEntityInterface, 'id' | 'instrumentId'>,
            periodStart: Date,
            nextPeriodStart: Date
        ) {
            const funds = yield* budgetSinkingFundRepository.getByBudget(budget.id);

            return yield* findSpentWithDrawsAgainst(budget, funds, periodStart, nextPeriodStart);
        });

        return {
            findSpentWithDraws,
            findSpentWithDrawsAgainst,
            findSpentEntries: Effect.fn('BudgetFundSpendService.findSpentEntries')(function* (
                budget: Pick<BudgetEntityInterface, 'id' | 'instrumentId'>,
                periodStart: Date,
                nextPeriodStart: Date
            ) {
                const { entries, draws } = yield* findSpentWithDraws(budget, periodStart, nextPeriodStart);

                return applyFundDraws(entries, draws);
            })
        };
    })
}) {
    static readonly layer = Layer.effect(BudgetFundSpendService, BudgetFundSpendService.make).pipe(
        Layer.provide([BudgetRepository.layer, BudgetSinkingFundRepository.layer])
    );
}
