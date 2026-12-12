import * as AsyncResult from 'effect/reactivity/AsyncResult';

import { useLiveAtomValue } from '../../@generic/hook/use-live-atom-value.hook';
import { useToday } from '../../@generic/hook/use-today.hook';
import { bootAtomRuntime } from '../../@generic/runtime/app.runtime';
import { databaseQueryFamily } from '../../@generic/utils/database-query-family.util';
import { useSetting } from '../../settings/hook/use-setting.hook';
import { BUDGET_PROJECTION_TABLES } from '../constant/budget-projection-tables.constant';
import { BudgetProjectionService } from '../service/budget-projection.service';

import type { LanguageEnum } from '@budgie/contracts';

export const activeBudgetWidgetAtom = databaseQueryFamily(
    BUDGET_PROJECTION_TABLES,
    BudgetProjectionService,
    (budgetProjectionService, [dayStart, language]: readonly [number, LanguageEnum]) =>
        budgetProjectionService.projectActiveMainWidget(new Date(dayStart), language),
    bootAtomRuntime
);

export const useGetActiveBudgetWidgetQuery = () => {
    const language = useSetting('language');
    const today = useToday();
    const dayStart = new Date(today).setHours(0, 0, 0, 0);
    const result = useLiveAtomValue(activeBudgetWidgetAtom([dayStart, language]));

    return {
        data: AsyncResult.getOrElse(result, () => null),
        isLoading: AsyncResult.isInitial(result)
    };
};
