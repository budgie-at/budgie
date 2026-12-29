import { describe, expect, it } from 'bun:test';

import { SyncEntrySetDecisionEnum } from '../src/apply/enum/sync-entry-set-decision.enum';
import { decideEntrySet } from '../src/apply/utils/decide-entry-set.util';

const { SERVER, MERGE, LOCAL } = SyncEntrySetDecisionEnum;

const entry = (amount: number, categoryId: number | null = null, categorySource = 'MCC_DEFAULT', accountId = 1) => ({
    amount,
    categoryId,
    categorySource,
    accountId
});
const part = (syncId: string, amount: number, categoryId: number | null = null) => ({ ...entry(amount, categoryId), syncId });
const moved = (amount: number) => entry(amount, null, 'MCC_DEFAULT', 2);
const recreated = (amount: number, categoryId: number | null = null, categorySource = 'MCC_DEFAULT') => ({
    ...entry(amount, categoryId, categorySource),
    syncId: 'recreated',
    createdAt: 2,
    updatedAt: 2,
    baseAmount: 3
});
const INPUT = { base: [entry(10)], isPending: true, isUploaded: true, isMoved: true, isSameIds: false, isSameCurrency: true };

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
        {
            row: '4: the same ids, both changed the amounts of a split',
            isSameIds: true,
            base: [part('a', 50), part('b', 30), part('c', 20)],
            local: [part('a', 50), part('b', 25), part('c', 25)],
            server: [part('a', 55), part('b', 25), part('c', 20)],
            decision: LOCAL
        },
        {
            row: '4: the same ids, the same new split on both sides, another fee',
            isSameIds: true,
            base: [part('a', 50), part('b', 50), { ...part('fee', 1), type: 'FEE' }],
            local: [part('a', 60), part('b', 40), { ...part('fee', 2), type: 'FEE' }],
            server: [part('a', 60), part('b', 40), { ...part('fee', 3), type: 'FEE' }],
            decision: MERGE
        },
        {
            row: '4: the same ids, only one side changed the amounts of a split',
            isSameIds: true,
            base: [part('a', 60), part('b', 40)],
            local: [part('a', 60, 1), part('b', 40)],
            server: [part('a', 50), part('b', 50)],
            decision: MERGE
        },
        {
            row: '4: the same ids, each side changed another end of a transfer',
            isSameIds: true,
            base: [
                { ...part('a', 10), type: 'CREDIT' },
                { ...part('b', 10), type: 'DEBIT' }
            ],
            local: [
                { ...part('a', 5), type: 'CREDIT' },
                { ...part('b', 10), type: 'DEBIT' }
            ],
            server: [
                { ...part('a', 10), type: 'CREDIT' },
                { ...part('b', 7), type: 'DEBIT' }
            ],
            decision: MERGE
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
        { row: '5: an account here, an amount there', local: [moved(10)], server: [entry(8)], decision: SERVER, account: 2 },
        { row: '6: an amount here, an account there', local: [recreated(7)], server: [moved(10)], decision: LOCAL, account: 2 },
        {
            row: '6: an account here, an amount there, other currency',
            isSameCurrency: false,
            local: [moved(10)],
            server: [entry(8)],
            decision: LOCAL
        },
        {
            row: '6: an amount here, an account there, other currency and the same ids',
            isSameIds: true,
            isSameCurrency: false,
            local: [entry(7)],
            server: [moved(10)],
            decision: LOCAL
        },
        { row: '6: no base', base: null, isSameIds: true, local: [entry(7)], server: [entry(8)], decision: LOCAL },
        {
            row: '6: no base, the account not changed here',
            base: null,
            isMoved: false,
            local: [recreated(7)],
            server: [{ ...moved(10), categoryId: 2, mccCategoryId: 3 }],
            decision: LOCAL,
            category: 2,
            account: 2,
            bankCategory: 3
        },
        {
            row: '6: an amount here, a bank category there',
            local: [recreated(7)],
            server: [{ ...entry(10), mccCategoryId: 3 }],
            decision: LOCAL,
            bankCategory: 3
        },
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
    ])('row $row', ({ row: _row, decision, category = null, account = null, bankCategory = null, ...input }) => {
        const decided = decideEntrySet({ ...INPUT, ...input });

        expect([
            decided.decision,
            ...['categoryId', 'accountId', 'mccCategoryId'].map(property => decided.overlay[property] ?? null)
        ]).toEqual([decision, category, account, bankCategory]);
    });
});
