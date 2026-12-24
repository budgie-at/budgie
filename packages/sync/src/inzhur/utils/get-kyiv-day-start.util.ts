import { kyivWallClockToEpochMilliseconds } from '../../core/utils/kyiv-wall-clock-to-epoch-milliseconds.util';

const MILLISECONDS_PER_DAY = 86_400_000;

export const getKyivDayStart = (day: string, offsetDays = 0): Date =>
    new Date(kyivWallClockToEpochMilliseconds(Date.parse(`${day}T00:00:00.000Z`) + offsetDays * MILLISECONDS_PER_DAY));
