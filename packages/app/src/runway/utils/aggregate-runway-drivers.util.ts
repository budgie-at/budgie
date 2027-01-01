import { RUNWAY_DRIVER_MIN_BURN_SHARE, RunwayDriverSeriesRowInterface } from '@budgie/contracts';

import { isEmptyArray, isDefined, isNotEmptyString, isPositiveNumber } from '@rnw-community/shared';

import { runwayMonthWeights } from './runway-month-weights.util';
import { spikeExcess } from './spike-excess.util';
import { weightedMean } from './weighted-mean.util';

import type { RunwayDriverBreakdownInterface } from '../interface/runway-driver-breakdown.interface';
import type { RunwaySeriesRowInterface } from '@budgie/contracts';

const NULL_DRIVER_KEY = -1;
const ONE_OFF_DRIVER_SHARE = 0.5;

export const aggregateRunwayDrivers = (
    rows: readonly RunwayDriverSeriesRowInterface[],
    series: readonly RunwaySeriesRowInterface[],
    isAllIn: boolean,
    referenceDate: Date
): RunwayDriverBreakdownInterface => {
    const monthKeys = series.map(row => row.month);
    const weights = runwayMonthWeights(series.length, referenceDate);
    const monthIndexByKey = new Map(monthKeys.map((month, index) => [month, index]));
    const rowsByDriverKey = new Map<number, RunwayDriverSeriesRowInterface[]>();

    for (const row of rows) {
        const driverKey = row.id ?? NULL_DRIVER_KEY;
        const driverRows = rowsByDriverKey.get(driverKey);

        if (isDefined(driverRows)) {
            driverRows.push(row);
        } else {
            rowsByDriverKey.set(driverKey, [row]);
        }
    }

    const driverEntries = [...rowsByDriverKey.values()].map(driverRows => {
        const firstRow = driverRows.at(0);
        const title = driverRows.reduce((currentTitle, row) => (isNotEmptyString(row.title) ? row.title : currentTitle), '');
        const monthlyAmounts = Array.from({ length: monthKeys.length }, () => 0);

        driverRows.forEach(row => {
            const monthIndex = monthIndexByKey.get(row.month);

            if (isDefined(monthIndex)) {
                monthlyAmounts[monthIndex] += row.amount;
            }
        });

        const oneOffAmounts = spikeExcess(monthlyAmounts, weights.at(-1) ?? 0);
        const averageAmount = weightedMean(monthlyAmounts, weights);
        const averageOneOffAmount = weightedMean(oneOffAmounts, weights);

        return {
            oneOffAmounts,
            driver: {
                id: isDefined(firstRow) ? firstRow.id : null,
                title,
                monthlyAmount: isAllIn ? averageAmount : averageAmount - averageOneOffAmount,
                isIrregular: isAllIn && isPositiveNumber(averageAmount) && averageOneOffAmount > averageAmount * ONE_OFF_DRIVER_SHARE,
                foldedDriverCount: 0
            }
        };
    });
    const drivers = driverEntries
        .map(entry => entry.driver)
        .filter(driver => isPositiveNumber(driver.monthlyAmount))
        .sort((left, right) => right.monthlyAmount - left.monthlyAmount);
    const irregularMonthlyAmounts = monthKeys.map((_, monthIndex) =>
        driverEntries.reduce((total, entry) => total + entry.oneOffAmounts[monthIndex], 0)
    );
    const minimumMonthlyAmount =
        weightedMean(
            series.map(row => row.expense),
            weights
        ) * RUNWAY_DRIVER_MIN_BURN_SHARE;
    const foldedDrivers = drivers.filter(driver => driver.monthlyAmount < minimumMonthlyAmount);

    if (isEmptyArray(foldedDrivers)) {
        return { drivers, irregularMonthlyAmounts };
    }

    return {
        drivers: [
            ...drivers.filter(driver => driver.monthlyAmount >= minimumMonthlyAmount),
            {
                id: null,
                title: '',
                monthlyAmount: foldedDrivers.reduce((total, driver) => total + driver.monthlyAmount, 0),
                isIrregular: false,
                foldedDriverCount: foldedDrivers.length
            }
        ],
        irregularMonthlyAmounts
    };
};
