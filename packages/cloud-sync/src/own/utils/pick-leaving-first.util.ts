import { isDefined, isNotEmptyArray } from '@rnw-community/shared';

import type { SyncParentChangeInterface } from '../interface/sync-parent-change.interface';

export const pickLeavingFirst = <T>(rows: readonly T[], readChange: (row: T) => SyncParentChangeInterface): readonly T[] => {
    const leaving = rows.filter(row => {
        const { before, after } = readChange(row);

        return isDefined(before) && before !== after;
    });
    const left = new Set(leaving.map(row => readChange(row).before));

    return isNotEmptyArray(leaving) ? leaving.filter(row => !left.has(readChange(row).syncId)) : rows;
};
