import { formatFinanceDay } from './format-finance-day.util';

export const formatFinancePeriodLabel = (from: Date, to: Date): string => `${formatFinanceDay(from)}..${formatFinanceDay(to)}`;
