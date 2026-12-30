import { OWN_SYNC_ZONES } from '../constant/own-sync-zones.constant';

export const buildIsOwnRowSql = (alias: string): string => `+${alias}.sync_zone IN (${OWN_SYNC_ZONES.map(zone => `'${zone}'`).join(', ')})`;
