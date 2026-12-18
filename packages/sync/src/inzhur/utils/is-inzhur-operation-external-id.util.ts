import { isString } from '@rnw-community/shared';

import { INZHUR_LEGACY_OPERATION_EXTERNAL_ID_PREFIX } from '../constant/inzhur-legacy-operation-external-id-prefix.constant';
import { INZHUR_OPERATION_EXTERNAL_ID_PREFIX } from '../constant/inzhur-operation-external-id-prefix.constant';

export const isInzhurOperationExternalId = (externalId: string | null | undefined): externalId is string =>
    isString(externalId) &&
    (externalId.startsWith(INZHUR_OPERATION_EXTERNAL_ID_PREFIX) || externalId.startsWith(INZHUR_LEGACY_OPERATION_EXTERNAL_ID_PREFIX));
