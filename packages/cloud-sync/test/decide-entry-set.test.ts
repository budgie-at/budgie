import { describe, expect, it } from '@effect/vitest';

import { SyncEntrySetDecisionEnum } from '../src/apply/enum/sync-entry-set-decision.enum';
import { decideEntrySet } from '../src/apply/utils/decide-entry-set.util';

const UNSENT = {
    isUnsent: true,
    isContentEqual: false,
    isUploaded: true,
    isCategoryOnlyLocal: false,
    isSameIds: true,
    hasBase: true,
    isOnlyRecategorisedHere: false
};

const { NOTHING, SERVER, MERGE, LOCAL } = SyncEntrySetDecisionEnum;

describe('decideEntrySet', () => {
    it.each([
        { row: '1: an unsent edit that equals the server set', input: { isContentEqual: true }, expected: NOTHING },
        { row: '2: no unsent edit', input: { isUnsent: false }, expected: SERVER },
        { row: '3: never uploaded', input: { isUploaded: false }, expected: SERVER },
        {
            row: '3: never uploaded, but only this set has a chosen category',
            input: { isUploaded: false, isCategoryOnlyLocal: true },
            expected: MERGE
        },
        { row: '4: the same entry ids and a known base', input: {}, expected: MERGE },
        { row: '5: other entry ids', input: { isSameIds: false }, expected: LOCAL },
        { row: '5: no base', input: { hasBase: false }, expected: LOCAL },
        {
            row: '6: other entry ids and only the category changed here',
            input: { isSameIds: false, isOnlyRecategorisedHere: true },
            expected: SERVER
        }
    ])('row $row', ({ input, expected }) => {
        expect(decideEntrySet({ ...UNSENT, ...input })).toBe(expected);
    });
});
