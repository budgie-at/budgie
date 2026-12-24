import { BudgetRepository } from '@budgie/budget';
import { InstrumentRepository } from '@budgie/contracts';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { isDefined, isPositiveNumber } from '@rnw-community/shared';

import { BudgetProjectionService } from '../../budget/service/budget-projection.service';
import { resolveBudgetWindow } from '../../budget/utils/resolve-budget-window.util';
import { DEFAULT_INSTRUMENT } from '../../settings/constants/default-instrument.constant';

import type { BudgetStatusInterface } from '@budgie/budget';
import type { BudgetEntityInterface } from '@budgie/contracts';

export class BudgetStatusQueryService extends Context.Service<BudgetStatusQueryService>()('@budgie/app/BudgetStatusQueryService', {
    make: Effect.gen(function* () {
        const budgetRepository = yield* BudgetRepository;
        const instrumentRepository = yield* InstrumentRepository;
        const budgetProjectionService = yield* BudgetProjectionService;

        const loadStatus = Effect.fnUntraced(function* (budget: BudgetEntityInterface, now: Date) {
            const [instrument, projection] = yield* Effect.all(
                [instrumentRepository.findById(budget.instrumentId), budgetProjectionService.project(budget, now)],
                { concurrency: 'unbounded' }
            );
            const status: BudgetStatusInterface = {
                budget,
                window: resolveBudgetWindow(budget, now),
                symbol: instrument?.symbol ?? DEFAULT_INSTRUMENT.symbol,
                projection
            };

            return status;
        });

        return {
            main: Effect.fn('BudgetStatusQueryService.main')(function* (now: Date) {
                const budget = yield* budgetRepository.findMain;

                if (!isDefined(budget) || !isPositiveNumber(budget.instrumentId)) {
                    return null;
                }

                return yield* loadStatus(budget, now);
            }),

            active: Effect.fn('BudgetStatusQueryService.active')(function* (now: Date) {
                const [mainBudgets, eventBudgets] = yield* Effect.all(
                    [budgetRepository.findAllMain, budgetRepository.findActiveEvents(now)],
                    {
                        concurrency: 'unbounded'
                    }
                );
                const startedEventBudgets = eventBudgets.filter(budget => !isDefined(budget.startsAt) || budget.startsAt <= now);

                return yield* Effect.forEach(
                    [...mainBudgets, ...startedEventBudgets].filter(budget => isPositiveNumber(budget.instrumentId)),
                    budget => loadStatus(budget, now),
                    { concurrency: 'unbounded' }
                );
            })
        };
    })
}) {
    static readonly layer = Layer.effect(BudgetStatusQueryService, BudgetStatusQueryService.make).pipe(
        Layer.provide([BudgetRepository.layer, InstrumentRepository.layer, BudgetProjectionService.layer])
    );
}
