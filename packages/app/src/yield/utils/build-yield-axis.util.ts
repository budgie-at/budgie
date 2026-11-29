import type { YieldAxisInterface } from '../interface/yield-axis.interface';

const NICE_TENTHS = [10, 12, 15, 20, 25, 30, 40, 50, 60, 75, 100] as const;
const DECIMAL_BASE = 10;
const LABEL_HEADROOM = (DECIMAL_BASE + 1) / DECIMAL_BASE;
const SIGNIFICANT_DIGITS = 12;
const CENTS = 100;
const EMPTY_AXIS: YieldAxisInterface = { top: 1, bottom: 0 };

export const buildYieldAxis = (maxValue: number, minValue: number): YieldAxisInterface => {
    const bottom = Math.min(minValue, 0);
    const reach = (maxValue > 0 ? maxValue : -bottom) * LABEL_HEADROOM;

    if (!Number.isFinite(maxValue) || !Number.isFinite(reach) || !Number.isFinite(bottom) || reach <= 0) {
        return EMPTY_AXIS;
    }

    const magnitude = DECIMAL_BASE ** Math.floor(Math.log10(reach));
    const tops = NICE_TENTHS.map(tenths => Number(((tenths * magnitude) / DECIMAL_BASE).toPrecision(SIGNIFICANT_DIGITS)));
    const top =
        tops.find(
            candidate =>
                candidate >= reach && Number.isInteger(Number((candidate * (candidate < 1 ? CENTS : 1)).toPrecision(SIGNIFICANT_DIGITS)))
        ) ?? Math.max(magnitude * DECIMAL_BASE, 1 / CENTS);

    return { top, bottom };
};
