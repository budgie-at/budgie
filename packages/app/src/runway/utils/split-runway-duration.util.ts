const MONTHS_PER_YEAR = 12;

export const splitRunwayDuration = (runwayMonths: number | null) => {
    const months = runwayMonths ?? 0;
    const isInYears = months >= MONTHS_PER_YEAR;

    return { isInYears, value: isInYears ? Math.floor(months / MONTHS_PER_YEAR) : Math.min(Math.round(months), MONTHS_PER_YEAR - 1) };
};
