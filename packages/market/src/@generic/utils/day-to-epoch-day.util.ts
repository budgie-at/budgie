const MS_PER_DAY = 86_400_000;
const MONTH_OFFSET = 1;

export const dayToEpochDay = (day: string): number =>
    Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - MONTH_OFFSET, Number(day.slice(8, 10))) / MS_PER_DAY;
