import { getKyivUtcOffsetMilliseconds } from '../../core/utils/get-kyiv-utc-offset-milliseconds.util';
import { INZHUR_OPERATION_EXTERNAL_ID_PREFIX } from '../constant/inzhur-operation-external-id-prefix.constant';

const MILLISECONDS_PER_SECOND = 1000;

export const toLegacyShiftedInzhurExternalId = (externalId: string): string => {
    const [seconds = '', ...rest] = externalId.slice(INZHUR_OPERATION_EXTERNAL_ID_PREFIX.length).split(':');
    const shiftedSeconds =
        Number(seconds) + getKyivUtcOffsetMilliseconds(Number(seconds) * MILLISECONDS_PER_SECOND) / MILLISECONDS_PER_SECOND;

    return `${INZHUR_OPERATION_EXTERNAL_ID_PREFIX}${[shiftedSeconds, ...rest].join(':')}`;
};
