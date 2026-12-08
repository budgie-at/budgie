import { convertToMicroUnits } from '@budgie/contracts';

import { seed } from '../seed/seed';

import type { FinanceSpendOverridesInterface } from './interface/finance-spend-overrides.interface';

export const spend = (accountId: number, amount: number, title: string, operatedAt: Date, overrides: FinanceSpendOverridesInterface = {}) =>
    seed.manualExpense({ accountId, amount: convertToMicroUnits(amount), operatedAt, title, ...overrides });
