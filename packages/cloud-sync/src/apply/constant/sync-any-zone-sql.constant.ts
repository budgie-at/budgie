import { HOUSEHOLD_SYNC_ZONE, PERSONAL_SYNC_ZONE } from '@budgie/contracts';

export const SYNC_ANY_ZONE_SQL = `sync_zone IN ('${PERSONAL_SYNC_ZONE}', '${HOUSEHOLD_SYNC_ZONE}')`;
