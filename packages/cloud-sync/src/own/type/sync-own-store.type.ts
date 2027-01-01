import type { SyncDocStoreEnum } from '@budgie/contracts';

export type SyncOwnStoreType = Exclude<SyncDocStoreEnum, SyncDocStoreEnum.FAMILY>;
