import { describe, expect, it } from 'bun:test';

import { SyncRecordTypeEnum } from '@budgie/contracts';

import { omitSyncFields } from '../src/own/utils/omit-sync-fields.util';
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

    it('ignores a replacement while the account is live', () => {
        const accounts = { old: replacedBy('card', LIVE), card: LIVE };
        const payment = makePayment([['old']]);

        expect(resolvePayment(accounts, payment)).toEqual({ from: 'old', lines: [['old', null]], gone: {} });
        expect(resolveAccounts(accounts)).toEqual(new Map(Object.entries(accounts)));
    });

    it('removes a payment together with its deleted account, also after a replacement', () => {
        const gone = { deletedAt: 900, isRemoved: true };

        expect(resolvePayment({ card: REMOVED }, makePayment([['card']])).gone).toEqual(gone);
        expect(resolvePayment({ old: replacedBy('card'), card: REMOVED }, makePayment([['old']])).gone).toEqual(gone);
        expect(resolvePayment({ card: REMOVED, other: LIVE }, makePayment([['card'], ['other']])).gone).toEqual({});
    });

    it('shows the payments of an archived account again only when a live account replaced it', () => {
        const payment = makePayment([['old', 900]]);

        expect(resolvePayment({ old: ARCHIVED }, payment)).toEqual({ from: 'old', lines: [['old', 900]], gone: { deletedAt: 900 } });
        expect(resolvePayment({ old: replacedBy('card'), card: LIVE }, payment)).toEqual({
            from: 'card',
            lines: [['card', null]],
            gone: {}
        });
    });

    it('keeps a payment that was deleted on its own hidden when its account is replaced', () => {
        const payment = makePayment([['old', 100]], { GONE: [{ deletedAt: 100 }, STAMP] });
        const hidden = { from: 'card', lines: [['card', 100]], gone: { deletedAt: 100 } };

        expect(resolvePayment({ old: replacedBy('card'), card: LIVE }, payment)).toEqual(hidden);
        expect(resolvePayment({ old: replacedBy('card'), card: ARCHIVED }, payment)).toEqual(hidden);
    });

    it('archives a payment with the account it ends on and leaves one that is also on a live account', () => {
        const hidden = { from: 'card', lines: [['card', 900]], gone: { deletedAt: 900 } };
        const accounts = { old: replacedBy('card'), card: ARCHIVED, removed: REMOVED, live: LIVE };

        expect(resolvePayment(accounts, makePayment([['old']]))).toEqual(hidden);
        expect(resolvePayment(accounts, makePayment([['card'], ['removed']])).gone).toEqual({ deletedAt: 900 });
        expect(resolvePayment(accounts, makePayment([['card'], ['live']]))).toEqual({
            from: 'card',
            lines: [
                ['card', null],
                ['live', null]
            ],
            gone: {}
        });
    });

    it('keeps a payment the user deleted deleted, also with live lines', () => {
        const accounts = { old: replacedBy('card'), card: LIVE };

        expect(resolvePayment(accounts, makePayment([['old']], REMOVED)).gone).toEqual({ deletedAt: 900, isRemoved: true });
        expect(resolvePayment(accounts, makePayment([['old']], ARCHIVED)).gone).toEqual({ deletedAt: 900 });
    });

    it('turns a transfer with an external account into an income or expense of the other account', () => {
        const external: SyncDocType = { ...ARCHIVED, isExternal: [{ isExternal: true }, STAMP] };
        const resolve = (type: string, fromAccountSyncId: string, toAccountSyncId: string) => {
            const entries = JSON.stringify([
                { accountSyncId: fromAccountSyncId, type: 'CREDIT', amount: 7, categorySyncId: 'food' },
                { accountSyncId: toAccountSyncId, type: 'DEBIT', amount: 7, categorySyncId: 'food' },
                { accountSyncId: 'live', type: 'FEE', amount: 1, categorySyncId: 'fee' }
            ]);
            const payment: SyncDocType = { CORE: [{ type, exchangeRate: 2, fromAccountSyncId, toAccountSyncId, entries }, STAMP] };
            const docs = new Map([['payment', payment]]);
            const types = new Map<string, string>([['payment', SyncRecordTypeEnum.TRANSACTION]]);
            const core = resolveSyncAccounts(docs, types, new Map([['external', external]])).get('payment')?.['CORE']?.[0];

            return { fields: omitSyncFields(core ?? {}, ['entries']), lines: readSyncLines(core?.['entries']) };
        };
        const fee = { accountSyncId: 'live', type: 'FEE', amount: 1, categorySyncId: 'fee' };

        expect(resolve('TRANSFER', 'external', 'live')).toEqual({
            fields: { type: 'INCOME', exchangeRate: 1, toAccountSyncId: 'live' },
            lines: [{ accountSyncId: 'live', type: 'DEBIT', amount: 7, categorySource: 'USER' }, fee]
        });
        expect(resolve('TRANSFER', 'live', 'external')).toEqual({
            fields: { type: 'EXPENSE', exchangeRate: 1, fromAccountSyncId: 'live' },
            lines: [{ accountSyncId: 'live', type: 'CREDIT', amount: 7, categorySource: 'USER' }, fee]
        });
        expect(resolve('TRANSFER', 'live', 'other')).toMatchObject({ fields: { type: 'TRANSFER', exchangeRate: 2 } });
        expect(resolve('EXPENSE', 'external', 'live')).toMatchObject({ fields: { type: 'EXPENSE', fromAccountSyncId: 'external' } });
    });
});
