import { format } from 'date-fns/format';

export const formatFinancePeriodLabel = (from: Date, to: Date): string => `${format(from, 'yyyy-MM-dd')}..${format(to, 'yyyy-MM-dd')}`;
