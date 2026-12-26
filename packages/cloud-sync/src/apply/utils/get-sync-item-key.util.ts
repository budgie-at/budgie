import type { SyncApplyItemInterface } from '../interface/sync-apply-item.interface';

export const getSyncItemKey = ({ decoded }: SyncApplyItemInterface): string => `${decoded.zone}|${decoded.recordName}`;
