import { isDefined } from '@rnw-community/shared';

import { kyivWallClockToEpochMilliseconds } from '../../core/utils/kyiv-wall-clock-to-epoch-milliseconds.util';
import { INZHUR_LEGACY_OPERATION_EXTERNAL_ID_PREFIX } from '../constant/inzhur-legacy-operation-external-id-prefix.constant';
import { INZHUR_OPERATION_EXTERNAL_ID_PREFIX } from '../constant/inzhur-operation-external-id-prefix.constant';
import { InzhurOperationKindEnum } from '../enum/inzhur-operation-kind.enum';

export const parseInzhurOperationExternalId = (externalId: string) => {
    const isLegacy = externalId.startsWith(INZHUR_LEGACY_OPERATION_EXTERNAL_ID_PREFIX);

    if (!isLegacy && !externalId.startsWith(INZHUR_OPERATION_EXTERNAL_ID_PREFIX)) {
        return null;
    }

    const prefix = isLegacy ? INZHUR_LEGACY_OPERATION_EXTERNAL_ID_PREFIX : INZHUR_OPERATION_EXTERNAL_ID_PREFIX;
    const [seconds, rawKind, , amountMicroUnits] = externalId.slice(prefix.length).split(':');
    const kind = Object.entries(InzhurOperationKindEnum).find(([name]) => name === rawKind)?.[1];
    const correctedSeconds = isLegacy ? Math.round(kyivWallClockToEpochMilliseconds(Number(seconds) * 1000) / 1000) : Number(seconds);

    return isDefined(kind) ? { occurredAt: new Date(correctedSeconds * 1000), kind, amountMicroUnits: Number(amountMicroUnits) } : null;
};
