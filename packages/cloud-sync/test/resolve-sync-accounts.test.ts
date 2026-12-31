import { describe, expect, it } from 'bun:test';

import { SyncRecordTypeEnum } from '@budgie/contracts';

import { readSyncLines } from '../src/own/utils/read-sync-lines.util';
import { resolveSyncAccounts } from '../src/own/utils/resolve-sync-accounts.util';

import type { SyncDocType } from '../src/own/type/sync-doc.type';

const STAMP = [1, 1000, 'a1'] as const;
const LIVE: SyncDocType = { title: [{ title: 'Card' }, STAMP] };
const ARCHIVED: SyncDocType = { GONE: [{ deletedAt: 900 }, STAMP] };
const REMOVED: SyncDocType = { GONE: [{ deletedAt: 900, isRemoved: true }, STAMP] };

const replacedBy = (parentSyncId: string, doc = REMOVED): SyncDocType => ({ ...doc, parentSyncId: [{ parentSyncId }, STAMP] });

const makePayment = (lines: readonly (readonly [account: string, deletedAt?: number])[], doc: SyncDocType = {}): SyncDocType => ({
    CORE: [
        {
            fromAccountSyncId: lines[0][0],
            entries: JSON.stringify(lines.map(([accountSyncId, deletedAt]) => ({ accountSyncId, ...(deletedAt && { deletedAt }) })))
        },
        STAMP
    ],
    ...doc
});

const resolvePayment = (
    accounts: Readonly<Record<string, SyncDocType>>,
    payment: SyncDocType
): Record<'from' | 'lines' | 'gone', unknown> => {
    const types = new Map<string, string>([['payment', SyncRecordTypeEnum.TRANSACTION]]);
    const known = new Map(Object.entries(accounts));
    const once = resolveSyncAccounts(new Map([['payment', payment]]), types, known);
    const doc = once.get('payment') ?? {};

    expect(resolveSyncAccounts(once, types, known)).toEqual(once);

    return {
        from: doc['CORE']?.[0]['fromAccountSyncId'],
        lines: readSyncLines(doc['CORE']?.[0]['entries']).map(line => [line['accountSyncId'], line['deletedAt'] ?? null]),
        gone: doc['GONE']?.[0] ?? {}
    };
};

const resolveAccounts = (accounts: Readonly<Record<string, SyncDocType>>) => {
    const known = new Map(Object.entries(accounts));
    const types = new Map<string, string>([...known.keys()].map(syncId => [syncId, SyncRecordTypeEnum.ACCOUNT] as const));

    return resolveSyncAccounts(known, types, known);
};

describe('resolveSyncAccounts', () => {
    it('follows a chain of replacements to the account that is left', () => {
        const accounts = { first: replacedBy('second'), second: replacedBy('third'), third: LIVE };

        expect(resolvePayment(accounts, makePayment([['first']]))).toEqual({ from: 'third', lines: [['third', null]], gone: {} });
    });

    it('keeps the smallest account of a cycle alive', () => {
        const accounts = { later: replacedBy('early'), early: replacedBy('later') };
        const resolved = resolveAccounts(accounts);

        expect(resolvePayment(accounts, makePayment([['later']]))).toEqual({ from: 'early', lines: [['early', null]], gone: {} });
        expect(resolved.get('early')).toEqual({ GONE: [{}, STAMP], parentSyncId: [{}, STAMP] });
        expect(resolved.get('later')?.['GONE']).toEqual([{ deletedAt: 900, isRemoved: true }, STAMP]);
    });

    it('leaves a child of a live account alone', () => {
        const accounts = { child: { parentSyncId: replacedBy('parent')['parentSyncId'] }, parent: LIVE };
        const payment = makePayment([['child']]);

        expect(resolvePayment(accounts, payment)).toEqual({ from: 'child', lines: [['child', null]], gone: {} });
        expect(resolveAccounts(accounts)).toEqual(new Map(Object.entries(accounts)));
    });

    it('removes a payment together with its deleted account, also after a replacement', () => {
        const gone = { deletedAt: 900, isRemoved: true };

        expect(resolvePayment({ card: REMOVED }, makePayment([['card']])).gone).toEqual(gone);
        expect(resolvePayment({ old: replacedBy('card'), card: REMOVED }, makePayment([['old']])).gone).toEqual(gone);
        expect(resolvePayment({ card: REMOVED, other: LIVE }, makePayment([['card'], ['other']])).gone).toEqual({});
    });

    it('shows the payments of an archived account again only when a live account replaced it', () => {
        const payment = makePayment([['old', 900]], ARCHIVED);

        expect(resolvePayment({ old: ARCHIVED }, payment)).toEqual({ from: 'old', lines: [['old', 900]], gone: { deletedAt: 900 } });
        expect(resolvePayment({ old: replacedBy('card'), card: LIVE }, payment)).toEqual({
            from: 'card',
            lines: [['card', null]],
            gone: {}
        });
        expect(resolvePayment({ old: replacedBy('card'), card: ARCHIVED }, payment).gone).toEqual({ deletedAt: 900 });
    });

    it('shows a payment again when it was moved off an archived account', () => {
        const accounts = { old: ARCHIVED, card: LIVE };

        expect(resolvePayment(accounts, makePayment([['card']], ARCHIVED)).gone).toEqual({});
        expect(resolvePayment(accounts, makePayment([['old', 900], ['card']], ARCHIVED)).gone).toEqual({ deletedAt: 900 });
    });

    it('keeps a payment the user deleted deleted', () => {
        expect(resolvePayment({ old: replacedBy('card'), card: LIVE }, makePayment([['old']], REMOVED)).gone).toEqual({
            deletedAt: 900,
            isRemoved: true
        });
    });
});
