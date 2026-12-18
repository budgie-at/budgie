import {
    KYIV_DAYLIGHT_SAVING_OFFSET_MILLISECONDS,
    KYIV_STANDARD_OFFSET_MILLISECONDS,
    getKyivUtcOffsetMilliseconds
} from './get-kyiv-utc-offset-milliseconds.util';

export const kyivWallClockToEpochMilliseconds = (wallClockAsUtcMilliseconds: number): number => {
    const daylightSavingCandidate = wallClockAsUtcMilliseconds - KYIV_DAYLIGHT_SAVING_OFFSET_MILLISECONDS;

    return getKyivUtcOffsetMilliseconds(daylightSavingCandidate) === KYIV_DAYLIGHT_SAVING_OFFSET_MILLISECONDS
        ? daylightSavingCandidate
        : wallClockAsUtcMilliseconds - KYIV_STANDARD_OFFSET_MILLISECONDS;
};
