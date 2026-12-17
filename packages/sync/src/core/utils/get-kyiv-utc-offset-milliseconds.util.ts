const MARCH_MONTH_INDEX = 2;
const OCTOBER_MONTH_INDEX = 9;
const KYIV_DST_SWITCH_UTC_HOUR = 1;
const MILLISECONDS_PER_HOUR = 60 * 60 * 1000;

export const KYIV_STANDARD_OFFSET_MILLISECONDS = 2 * MILLISECONDS_PER_HOUR;
export const KYIV_DAYLIGHT_SAVING_OFFSET_MILLISECONDS = 3 * MILLISECONDS_PER_HOUR;

const findLastSundayUtc = (year: number, monthIndex: number): number => {
    const lastDayOfMonth = new Date(Date.UTC(year, monthIndex + 1, 0));

    return Date.UTC(year, monthIndex, lastDayOfMonth.getUTCDate() - lastDayOfMonth.getUTCDay(), KYIV_DST_SWITCH_UTC_HOUR);
};

export const getKyivUtcOffsetMilliseconds = (epochMilliseconds: number): number => {
    const year = new Date(epochMilliseconds).getUTCFullYear();

    return epochMilliseconds >= findLastSundayUtc(year, MARCH_MONTH_INDEX) &&
        epochMilliseconds < findLastSundayUtc(year, OCTOBER_MONTH_INDEX)
        ? KYIV_DAYLIGHT_SAVING_OFFSET_MILLISECONDS
        : KYIV_STANDARD_OFFSET_MILLISECONDS;
};
