import { describe, expect, it } from '@effect/vitest';

import { SYNC_LOST_MERGE_ID } from '../src/apply/constant/sync-lost-merge-id.constant';
import { decideMergeParent } from '../src/apply/utils/decide-merge-parent.util';

const side = (parent: number | null, isMarked = false) => ({ parent, isMarked });

const NONE = side(null);
const FIRST = side(1);
const SECOND = side(2);

describe('decideMergeParent', () => {
    it.each([
        { row: '1: the row ends up deleted', base: NONE, local: FIRST, server: FIRST, isDeleted: true, expected: null },
        { row: '1: the winning merge does not exist here', base: NONE, local: NONE, server: side(SYNC_LOST_MERGE_ID), expected: null },
        { row: '2: no unsent local change', base: NONE, local: FIRST, server: NONE, isLocalChanged: false, expected: null },
        { row: '5: both sides name the same merge', base: NONE, local: FIRST, server: FIRST, expected: 1 },
        { row: '3: server equals base without a server undo', base: NONE, local: FIRST, server: NONE, expected: 1 },
        { row: '4: the server dropped the parent of the base', base: FIRST, local: side(2, true), server: NONE, expected: null },
        { row: '4: the server newly marked the row', base: NONE, local: FIRST, server: side(null, true), expected: null },
        { row: '4: this device undid its merge', base: FIRST, local: NONE, server: SECOND, isLocalUndone: true, expected: null },
        { row: '5: two different merges keep the server one', base: NONE, local: FIRST, server: SECOND, expected: 2 },
        { row: '5: a marked local merge beats an unmarked one', base: NONE, local: side(1, true), server: SECOND, expected: 1 }
    ])('row $row', ({ base, local, server, isLocalChanged = true, isLocalUndone = false, isDeleted = false, expected }) => {
        expect(decideMergeParent({ base, local, server, isLocalChanged, isLocalUndone, isDeleted })).toBe(expected);
    });
});
