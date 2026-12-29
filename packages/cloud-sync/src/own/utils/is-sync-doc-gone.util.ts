import { isDefined } from '@rnw-community/shared';

import { SYNC_UNIT } from '../constant/sync-unit.constant';

import type { SyncDocType } from '../type/sync-doc.type';

export const isSyncDocGone = (doc: SyncDocType): boolean => isDefined(doc[SYNC_UNIT.GONE]?.[0]['deletedAt']);
