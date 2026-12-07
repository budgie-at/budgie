const WEEKLY_SAMPLING_DAYS = 366;
const DAYS_PER_WEEK = 7;

export const sampleChartPoints = <T>(points: readonly T[]): T[] =>
    points.length > WEEKLY_SAMPLING_DAYS
        ? points.filter((_point, index) => (points.length - 1 - index) % DAYS_PER_WEEK === 0)
        : [...points];
