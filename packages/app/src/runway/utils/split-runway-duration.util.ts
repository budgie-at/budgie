const MONTHS_PER_YEAR = 12;

export const splitRunwayDuration = (runwayMonths: number) => {
    const isInYears = runwayMonths >= MONTHS_PER_YEAR;

    return {
        isInYears,
        value: isInYears ? Math.floor(runwayMonths / MONTHS_PER_YEAR) : Math.min(Math.round(runwayMonths), MONTHS_PER_YEAR - 1)
    };
};
