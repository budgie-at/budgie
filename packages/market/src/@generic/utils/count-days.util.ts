import { dayToEpochDay } from './day-to-epoch-day.util';

export const countDays = (fromDay: string, lastDay: string) => dayToEpochDay(lastDay) - dayToEpochDay(fromDay) + 1;
