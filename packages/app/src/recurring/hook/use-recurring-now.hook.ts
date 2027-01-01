import { startOfDay } from 'date-fns/startOfDay';

import { useToday } from '../../@generic/hook/use-today.hook';

export const useRecurringNow = (): Date => startOfDay(useToday());
