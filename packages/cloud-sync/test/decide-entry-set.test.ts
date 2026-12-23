import { describe, expect, it } from '@effect/vitest';

import { SyncEntrySetDecisionEnum } from '../src/apply/enum/sync-entry-set-decision.enum';
import { decideEntrySet } from '../src/apply/utils/decide-entry-set.util';

const { SERVER, MERGE, LOCAL } = SyncEntrySetDecisionEnum;

const entry = (amount: number, categoryId: number | null = null, categorySource = 'MCC_DEFAULT') => ({
    amount,
    categoryId,
    categorySource,
    accountId: 1
});
const recreated = (amount: number, categoryId: number | null = null, categorySource = 'MCC_DEFAULT') => ({
    ...entry(amount, categoryId, categorySource),
    syncId: 'recreated',
    createdAt: 2,
    updatedAt: 2,
    baseAmount: 3
});
const INPUT = { base: [entry(10)], isPending: true, isUploaded: true, isSameIds: false };

describe('decideEntrySet', () => {
    it.each([
        { row: '1: equal contents', local: [recreated(7)], server: [entry(7)], decision: SERVER },
        { row: '2: no unsent edit', isPending: false, local: [entry(7)], server: [entry(8)], decision: SERVER },
        { row: '2: only recreated here', local: [recreated(10)], server: [entry(8)], decision: SERVER },
        {
            row: '2: only recreated here, split',
            base: [entry(4), entry(6)],
            local: [recreated(6), recreated(4)],
            server: [entry(8)],
            decision: SERVER
        },
        { row: '3: never uploaded', base: null, isUploaded: false, local: [entry(7)], server: [entry(8)], decision: SERVER },
        {
            row: '3: never uploaded, but only this set has a chosen category',
            base: null,
            isUploaded: false,
            local: [entry(7, 1, 'USER')],
            server: [entry(8)],
            decision: LOCAL
        },
        {
            row: '4: the same ids and a known base',
            isSameIds: true,
            local: [entry(7)],
            server: [entry(8, 2)],
            decision: MERGE,
            category: 2
        },
        { row: '5: only the server changed the rest', local: [recreated(10, 1)], server: [entry(8)], decision: SERVER, category: 1 },
        { row: '5: both changed the category', local: [recreated(10, 1)], server: [entry(8, 2)], decision: SERVER, category: 1 },
        { row: '5: a chosen category there', local: [recreated(10, 1, 'RULE')], server: [entry(8, 2, 'USER')], decision: SERVER },
        {
            row: '5: several entries',
            base: [entry(4), entry(6)],
            local: [recreated(4, 1), recreated(6, 1)],
            server: [entry(4), entry(8)],
            decision: SERVER
        },
        { row: '6: no base', base: null, isSameIds: true, local: [entry(7)], server: [entry(8)], decision: LOCAL },
        { row: '6: the server changed nothing', local: [recreated(7, 1)], server: [recreated(10)], decision: LOCAL },
        { row: '6: both changed the rest', local: [recreated(7)], server: [entry(8, 2)], decision: LOCAL, category: 2 },
        { row: '6: only the server changed the category', local: [recreated(7)], server: [entry(10, 2)], decision: LOCAL, category: 2 },
        { row: '6: both changed only the category', local: [recreated(10, 1)], server: [entry(10, 2)], decision: LOCAL },
        {
            row: '6: a category moved between two entries',
            base: [entry(4, 1), entry(6)],
            local: [recreated(4), recreated(6, 1)],
            server: [entry(4, 2), entry(6)],
            decision: LOCAL
        }
    ])('row $row', ({ row: _row, decision, category = null, ...input }) => {
        const decided = decideEntrySet({ ...INPUT, ...input });

        expect([decided.decision, decided.category?.['categoryId'] ?? null]).toEqual([decision, category]);
    });
});
