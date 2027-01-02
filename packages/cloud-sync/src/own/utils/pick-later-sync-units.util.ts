import { isDefined } from '@rnw-community/shared';

import { isLaterSyncStamp } from './is-later-sync-stamp.util';

import type { SyncDocType } from '../type/sync-doc.type';

export const pickLaterSyncUnits = (doc: SyncDocType, other: SyncDocType): SyncDocType =>
    Object.fromEntries(
        Object.entries(doc).filter(([unit, cell]) => {
            const otherCell = other[unit];

            return isDefined(cell) && (!isDefined(otherCell) || isLaterSyncStamp(cell[1], otherCell[1]));
        })
    );
