import { CLOUD_SYNC_RECORDS } from '../constant/cloud-sync-records.constant';

export const isOwnZoneName = (zoneName: string | undefined): boolean => zoneName?.startsWith(CLOUD_SYNC_RECORDS.ownZonePrefix) ?? false;
