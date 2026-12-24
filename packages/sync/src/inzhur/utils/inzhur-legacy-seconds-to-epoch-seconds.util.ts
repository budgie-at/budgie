import { kyivWallClockToEpochMilliseconds } from '../../core/utils/kyiv-wall-clock-to-epoch-milliseconds.util';

const MILLISECONDS_PER_SECOND = 1000;

export const inzhurLegacySecondsToEpochSeconds = (legacySeconds: string): number =>
    kyivWallClockToEpochMilliseconds(Number(legacySeconds) * MILLISECONDS_PER_SECOND) / MILLISECONDS_PER_SECOND;
