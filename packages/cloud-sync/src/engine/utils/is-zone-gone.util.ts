import { ICloudErrorCode } from '../../transport/enum/icloud-error-code.enum';

import type { CloudSyncTransportError } from '../error/cloud-sync-transport.error';

export const isZoneGone = ({ code }: Pick<CloudSyncTransportError, 'code'>): boolean =>
    code === ICloudErrorCode.ZONE_NOT_FOUND || code === ICloudErrorCode.USER_DELETED_ZONE;
