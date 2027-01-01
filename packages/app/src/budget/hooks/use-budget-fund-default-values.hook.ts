import { useState } from 'react';

import { resolveBudgetFundDefaultDueDate } from '../utils/resolve-budget-fund-default-due-date.util';

import type { BudgetFundFormValues } from '../constant/budget-fund-form-schema.constant';
import type { BudgetWindowSourceInterface } from '../interface/budget-window-source.interface';

export const useBudgetFundDefaultValues = (budget: BudgetWindowSourceInterface): BudgetFundFormValues => {
    const [openedAt] = useState(() => new Date());

    return {
        name: '',
        categoryId: 0,
        targetAmount: 0,
        dueAtMs: resolveBudgetFundDefaultDueDate(budget, openedAt).getTime(),
        repeatEveryMonths: null,
        recurringSeriesId: null
    };
};
