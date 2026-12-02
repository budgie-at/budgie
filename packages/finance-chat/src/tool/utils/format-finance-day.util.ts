import { format } from 'date-fns/format';

export const formatFinanceDay = (date: Date): string => format(date, 'yyyy-MM-dd');
