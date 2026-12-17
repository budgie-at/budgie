import {
    KYIV_DAYLIGHT_SAVING_OFFSET_MILLISECONDS,
    KYIV_STANDARD_OFFSET_MILLISECONDS,
    getKyivUtcOffsetMilliseconds
} from '../../core/utils/get-kyiv-utc-offset-milliseconds.util';

const MILLISECONDS_PER_SECOND = 1000;

export const correctLegacyInzhurSeconds = (legacySeconds: number): number => {
    const legacyMilliseconds = legacySeconds * MILLISECONDS_PER_SECOND;
    const daylightSavingCandidate = legacyMilliseconds - KYIV_DAYLIGHT_SAVING_OFFSET_MILLISECONDS;
    const correctedMilliseconds =
        getKyivUtcOffsetMilliseconds(daylightSavingCandidate) === KYIV_DAYLIGHT_SAVING_OFFSET_MILLISECONDS
            ? daylightSavingCandidate
            : legacyMilliseconds - KYIV_STANDARD_OFFSET_MILLISECONDS;

    return correctedMilliseconds / MILLISECONDS_PER_SECOND;
};
