import { RUNWAY_WINDOW_MONTHS } from '@budgie/contracts';
import { getDaysInMonth } from 'date-fns/getDaysInMonth';

const HALF_LIFE_MONTHS = 6;

export const runwayMonthWeights = (monthCount: number, referenceDate: Date): number[] => {
    const monthProgress = (referenceDate.getDate() - 1) / getDaysInMonth(referenceDate);

    return Array.from({ length: monthCount }, (_, index) => {
        const monthsSinceNewest = monthCount - 1 - index;
        const weight = monthsSinceNewest === 0 ? monthProgress : 0.5 ** ((monthsSinceNewest - 1 + monthProgress) / HALF_LIFE_MONTHS);

        return monthsSinceNewest === RUNWAY_WINDOW_MONTHS - 1 ? weight * (1 - monthProgress) : weight;
    });
};
