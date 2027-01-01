import { isDefined } from '@rnw-community/shared';

import { RUNWAY_MINIMUM_MONTHS } from '../constant/runway-minimum-months.constant';

import { runwayMonthWeights } from './runway-month-weights.util';
import { spikeExcess } from './spike-excess.util';
import { weightedMean } from './weighted-mean.util';

import type { ComputeRunwayParams } from '../interface/compute-runway-params.interface';
import type { RunwayComputationInterface } from '../interface/runway-computation.interface';

const AVERAGE_DAYS_PER_MONTH = 30.4375;
const MILLISECONDS_PER_DAY = 86_400_000;
const MILLISECONDS_PER_MONTH = AVERAGE_DAYS_PER_MONTH * MILLISECONDS_PER_DAY;
const MAX_FORESEEABLE_MONTHS = 60;
const ROUNDING_PRECISION = 1_000_000;

const runsOutDate = (referenceDate: Date, months: number | null): Date | null =>
    isDefined(months) && months <= MAX_FORESEEABLE_MONTHS ? new Date(referenceDate.getTime() + months * MILLISECONDS_PER_MONTH) : null;

export const computeRunway = (params: ComputeRunwayParams): RunwayComputationInterface => {
    const { series, liquid, irregularMonthlyAmounts, isAllIn, referenceDate } = params;
    const rows = series.length < RUNWAY_MINIMUM_MONTHS ? [] : series;
    const weights = runwayMonthWeights(rows.length, referenceDate);
    const incomes = rows.map(row => row.income);
    const oneOffIncomes = isAllIn ? [] : spikeExcess(incomes, weights.at(-1) ?? 0);
    const typicalIncomes = incomes.map((amount, index) => amount - (oneOffIncomes.at(index) ?? 0));
    const typicalExpenses = rows.map((row, index) => row.expense - (isAllIn ? 0 : (irregularMonthlyAmounts.at(index) ?? 0)));
    const burn = weightedMean(typicalExpenses, weights);
    const income = weightedMean(typicalIncomes, weights);
    const net = income - burn;
    const netSeries = typicalIncomes.map((amount, index) => amount - typicalExpenses[index]);
    const monthsLeft = net < 0 ? Math.round((Math.max(liquid, 0) / Math.abs(net)) * ROUNDING_PRECISION) / ROUNDING_PRECISION : null;

    return {
        burn,
        income,
        net,
        liquid,
        runwayMonths: isDefined(monthsLeft) ? Math.min(monthsLeft, MAX_FORESEEABLE_MONTHS) : null,
        runsOutAt: runsOutDate(referenceDate, monthsLeft),
        netStandardDeviation: Math.sqrt(
            weightedMean(
                netSeries.map(value => (value - net) ** 2),
                weights
            )
        ),
        monthsUsed: series.length,
        isPositive: net >= 0
    };
};
