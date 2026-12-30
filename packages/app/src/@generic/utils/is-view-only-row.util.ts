import { OWN_SYNC_ZONES } from '@budgie/contracts';

export const isViewOnlyRow = (row: { readonly syncZone: string }) => !OWN_SYNC_ZONES.includes(row.syncZone);
