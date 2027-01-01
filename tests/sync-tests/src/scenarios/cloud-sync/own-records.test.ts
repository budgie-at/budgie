import { buildTransferFeeEntries } from '@app/transaction/utils/build-transfer-fee-entries.util';
import { buildTransferFormEntries } from '@app/transaction/utils/build-transfer-form-entries.util';
import { CategorySourceEnum, convertFromMicroUnits, SYNC_SHARING_ID, TransactionRepository } from '@budgie/contracts';
import { TransactionService } from '@budgie/ledger';
import { expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as TestClock from 'effect/testing/TestClock';

import { AMOUNT, EDITED_AMOUNT } from '../../harness/cloud/merge-edits';
import { makeFamilyZone, openOwnDevices, openOwnFamily, settleOwnDevices } from '../../harness/cloud/own-devices';
import { deliver, expectNeverPublished, foldBothWays, publishBeforeAccount, splitByAccount } from '../../harness/cloud/own-steps';

import type { OwnDevice } from '../../harness/cloud/own-devices';

const COMMENTS = `SELECT COALESCE(comment, '') AS value FROM transactions WHERE deleted_at IS NULL ORDER BY external_id`;

it.effect('edits of different parts on two phones both hold', () =>
    Effect.gen(function* () {
        const { phone, tablet, settle } = yield* openOwnFamily;

        yield* tablet.editAmount('tx-expense');
        yield* phone.edit(`UPDATE transactions SET comment = 'lunch', updated_by = 'user' WHERE external_id = 'tx-expense'`);
        yield* settle;
        yield* phone.expectAmounts('tx-expense', [EDITED_AMOUNT]);
        expect(yield* phone.column(COMMENTS)).toEqual(['lunch', '']);
        expect(yield* tablet.state).toEqual(yield* phone.state);
    })
);

const saveTransfer = Effect.fnUntraced(function* (device: OwnDevice, from: string, to: string, destination: number = EDITED_AMOUNT) {
    const [id] = yield* device.column<number>('SELECT id AS value FROM transactions');
    const fromAccountId = yield* device.accountId(from);
    const toAccountId = yield* device.accountId(to);

    yield* device.onServices(
        Effect.gen(function* () {
            const [{ entries }] = yield* (yield* TransactionRepository).findByIds([id]);
            const stored = entries.map(entry => ({ ...entry, amount: convertFromMicroUnits(entry.amount) }));
            const transfer = { fromAccountId, toAccountId, amount: convertFromMicroUnits(AMOUNT) };

            yield* (yield* TransactionService).updateById(id, {
                fromAccountId,
                toAccountId,
                exchangeRate: AMOUNT / destination,
                tagIds: [],
                entries: [
                    ...buildTransferFormEntries(stored, transfer, convertFromMicroUnits(destination)),
                    ...buildTransferFeeEntries(stored, transfer)
                ]
            });
        })
    );
});

const openTransferEditors = Effect.gen(function* () {
    const devices = yield* openOwnDevices(['a1', 'a2']);
    const [phone, tablet] = devices;

    yield* phone.seed.accountPair();
    yield* phone.openAccount('Spare A');
    yield* phone.openAccount('Spare B');

    return { devices, phone, tablet, settle: settleOwnDevices(devices) };
});

for (const hasOperation of [true, false]) {
    it.effect(`converted bank transfers preserve opposite moves ${hasOperation ? 'with' : 'without'} operation metadata`, () =>
        Effect.gen(function* () {
            const { devices, phone, tablet, settle } = yield* openTransferEditors;

            yield* phone.bank('bank');

            if (hasOperation) {
                yield* phone.run('UPDATE transaction_entries SET operation_instrument_id = 2, operation_amount = ?', EDITED_AMOUNT);
            }

            yield* phone.convertExpense('bank');
            yield* phone.run(`UPDATE transaction_entries SET to_iban = 'bank-iban', provider_balance = 123,
                mcc_category_id = (SELECT MAX(id) FROM mcc_categories), exchange_rate = 1.2 WHERE type = 'CREDIT'`);
            yield* settle;
            yield* saveTransfer(tablet, 'mono-from', 'Spare B', AMOUNT);
            yield* tablet.provide(tablet.own.absorb());
            yield* TestClock.adjust(1000);
            yield* saveTransfer(phone, 'Spare A', 'mono-to', AMOUNT);
            yield* phone.publish();

            const [original, moved] = phone.zone.history
                .filter(row => row.recordType === 'Transaction')
                .map(row => row.doc['CORE']?.[0]['entries']);

            expect(original).toContain('"externalId":"bank"');
            expect(original).toContain('"mccCategoryCode"');
            expect(original).toContain('"providerBalance":123');
            expect(original).toContain('"toIban":"bank-iban"');
            expect(original).toContain('"exchangeRate":1.2');
            expect(String(original).includes('"operationInstrumentCode":"EUR"')).toBe(hasOperation);
            expect(String(original).includes(`"operationAmount":${EDITED_AMOUNT}`)).toBe(hasOperation);
            expect(moved).not.toContain('operation');
            expect(moved).not.toContain('externalId');
            yield* settle;

            for (const device of devices) {
                expect(
                    yield* device.column(`SELECT a.external_id AS value FROM transaction_entries e INNER JOIN accounts a ON a.id = e.account_id
                    WHERE e.operation_instrument_id IS NULL AND e.operation_amount IS NULL AND e.external_id IS NULL
                    AND e.to_iban IS NULL AND e.provider_balance IS NULL AND e.mcc_category_id IS NULL AND e.exchange_rate = 1
                    ORDER BY e.type`)
                ).toEqual(['Spare A', 'Spare B']);
            }
        })
    );
}

for (const isFeeEdited of [false, true]) {
    it.effect(
        `opposite transfer moves ${isFeeEdited ? 'use the later whole edit for a changed fee' : 'keep a stable fee on its side'}`,
        () =>
            Effect.gen(function* () {
                const { devices, phone, tablet, settle } = yield* openTransferEditors;

                yield* phone.topUp;
                yield* phone.edit(`INSERT INTO transaction_entries (sync_id, type, account_id, transaction_id, amount, category_id)
                SELECT 'fee', 'FEE', account_id, transaction_id, 1000000, 1 FROM transaction_entries WHERE type = 'DEBIT'`);
                yield* settle;
                yield* saveTransfer(tablet, 'mono-from', 'Spare B', AMOUNT);

                if (isFeeEdited) {
                    yield* tablet.edit("UPDATE transaction_entries SET amount = 2000000 WHERE type = 'FEE'");
                }

                yield* tablet.provide(tablet.own.absorb());
                yield* TestClock.adjust(1000);
                yield* saveTransfer(phone, 'Spare A', 'mono-to', AMOUNT);
                yield* settle;

                for (const device of devices) {
                    const target = isFeeEdited ? 'mono-to' : 'Spare B';

                    expect(
                        yield* device.column(`SELECT a.external_id AS value FROM transaction_entries e INNER JOIN accounts a ON a.id = e.account_id
                    WHERE e.type != 'FEE' OR (e.sync_id = 'fee' AND e.amount = 1000000 AND e.category_id = 1) ORDER BY e.type`)
                    ).toEqual(['Spare A', target, target]);
                    yield* device.matchesLedger;
                }
            })
    );
}

const holdTransfer = Effect.fnUntraced(function* (isShared: boolean) {
    const devices = yield* openOwnDevices(['a1', 'a2']);
    const [phone, tablet] = devices;
    const family = makeFamilyZone('a');
    const settle = settleOwnDevices(devices);

    yield* phone.seed.accountPair();
    yield* phone.topUp;
    yield* tablet.join(family);
    yield* settle;

    const [source, target] = yield* tablet.column<string>('SELECT sync_id AS value FROM accounts ORDER BY external_id');
    const [transfer] = yield* tablet.column<string>('SELECT sync_id AS value FROM transactions');

    if (isShared) {
        yield* tablet.share(source);
        yield* settle;
    }

    yield* tablet.openAccount('Spare B');
    yield* saveTransfer(tablet, 'mono-from', 'Spare B', AMOUNT);
    yield* tablet.provide(tablet.own.absorb());
    yield* TestClock.adjust(1000);
    yield* phone.openAccount('Spare A');
    yield* saveTransfer(phone, 'Spare A', 'mono-to', AMOUNT);
    yield* phone.publish();

    const { accounts, others } = splitByAccount(phone, tablet);

    yield* deliver(tablet, others);
    yield* tablet.expectState({ pending: 1 });

    return { tablet, source, target, family, transfer, accounts, settle };
});

it.effect('a held transfer delays opening a share until both moves are confirmed', () =>
    Effect.gen(function* () {
        const { tablet, target, family, accounts, settle } = yield* holdTransfer(false);

        yield* tablet.share(target);
        yield* tablet.publish(100, true);
        expect(tablet.zone.records.has(SYNC_SHARING_ID)).toBe(false);
        yield* deliver(tablet, accounts);
        yield* settle;
        expect(tablet.zone.records.has(SYNC_SHARING_ID)).toBe(true);
        expect(family.history.filter(row => row.recordType === 'Transaction')).toEqual([]);
    })
);

it.effect('a held transfer retracts a stale family copy and allows closing the share', () =>
    Effect.gen(function* () {
        const { tablet, source, target, family, transfer } = yield* holdTransfer(true);
        const name = `${tablet.person}/${transfer}`;
        const version = family.history.length;

        expect(family.records.get(name)?.record.copy.value?.['fromAccountSyncId']).toBe(source);
        yield* tablet.publish(100, true);
        expect(
            family.history
                .slice(version)
                .filter(row => row.name === name)
                .map(row => row.copy.value)
        ).toEqual([null]);
        expect(
            yield* tablet.column(`SELECT a.external_id AS value FROM transaction_entries e INNER JOIN accounts a ON a.id = e.account_id
            ORDER BY e.type`)
        ).toEqual(['mono-from', 'Spare B']);
        yield* tablet.share(source, false);
        yield* tablet.share(target);
        yield* tablet.publish(100, true);

        const sharing = tablet.zone.records.get(SYNC_SHARING_ID)?.record.doc;

        expect(sharing?.[source]?.[0]).toEqual({});
        expect(sharing?.[target]).toBeUndefined();
        yield* tablet.expectState({ pending: 1 });
    })
);

it.effect('deleting a held transfer publishes the deletion before the missing account arrives', () =>
    Effect.gen(function* () {
        const { tablet, transfer, accounts, settle } = yield* holdTransfer(true);
        const [id] = yield* tablet.column<number>('SELECT id AS value FROM transactions');

        yield* tablet.onServices(Effect.flatMap(TransactionService, service => service.deleteById(id)));
        yield* tablet.publish(100, true);
        expect(tablet.zone.records.get(transfer)?.record.doc['GONE']?.[0]['deletedAt']).toBeDefined();
        yield* tablet.expectState({ pending: 0 });
        yield* deliver(tablet, accounts);
        yield* settle;
        yield* tablet.expectState({ balances: [], pending: 0 });
    })
);

it.effect('changing the amount of a held transfer uses the later whole edit before the missing account arrives', () =>
    Effect.gen(function* () {
        const { tablet, transfer, source, accounts, settle } = yield* holdTransfer(false);

        yield* TestClock.adjust(1000);
        yield* saveTransfer(tablet, 'mono-from', 'Spare B');
        yield* tablet.publish(100, true);

        const core = tablet.zone.records.get(transfer)?.record.doc['CORE']?.[0];

        expect(core?.['entries']).toContain(`"amount":${EDITED_AMOUNT}`);
        expect(core?.['fromAccountSyncId']).toBe(source);
        yield* tablet.expectState({ pending: 0 });
        yield* deliver(tablet, accounts);
        yield* settle;
        yield* tablet.expectState({ balances: [-AMOUNT, EDITED_AMOUNT], pending: 0 });
    })
);

for (const { name, isTabletFirst, isDelayed, isCsv = false } of [
    { name: 'CSV external IDs are blank', isTabletFirst: false, isDelayed: true, isCsv: true },
    { name: 'the original source is archived after moving', isTabletFirst: false, isDelayed: false },
    { name: 'the later source arrives before its account', isTabletFirst: false, isDelayed: true },
    { name: 'the earlier destination arrives before its account', isTabletFirst: true, isDelayed: true }
]) {
    it.effect(`cross-currency editor saves keep both transfer moves and their valuations when ${name}`, () =>
        Effect.gen(function* () {
            const devices = yield* openOwnDevices(['a1', 'a2']);
            const [phone, tablet] = devices;
            const [first, second] = isTabletFirst ? [tablet, phone] : devices;
            const settle = settleOwnDevices(devices);

            yield* phone.seed.accountPair();
            yield* phone.run("UPDATE accounts SET instrument_id = 2 WHERE external_id = 'mono-to'");
            yield* phone.topUp;
            if (isCsv) {
                yield* phone.run("UPDATE transactions SET external_id = '', external_source = 'CSV'");
                yield* phone.run("UPDATE transaction_entries SET external_id = ''");
            }
            yield* phone.run('UPDATE transactions SET exchange_rate = 1.42857');
            yield* phone.edit("UPDATE transaction_entries SET amount = ? WHERE type = 'DEBIT'", EDITED_AMOUNT);
            yield* settle;
            yield* tablet.run('UPDATE settings SET default_instrument_id = 2');
            yield* tablet.openAccount('Spare B', 'EUR');
            yield* saveTransfer(tablet, 'mono-from', 'Spare B');
            yield* tablet.provide(tablet.own.absorb());
            yield* TestClock.adjust(1000);
            yield* phone.openAccount('Spare A');
            yield* saveTransfer(phone, 'Spare A', 'mono-to');

            if (!isDelayed) {
                yield* phone.archive('mono-from');
            }

            yield* first.publish();

            const { accounts, others } = splitByAccount(first, second);

            if (isDelayed) {
                yield* deliver(second, others);
                yield* second.expectState({ pending: 1 });
                expect((yield* second.provide(second.own.findUploads(100))).map(row => row.recordType)).toEqual(['Account']);
            }

            yield* deliver(second, accounts);
            yield* second.publish(100, true);
            expect(yield* settle).toBe(1);

            if (!isDelayed) {
                yield* tablet.expectCount("accounts WHERE external_id = 'mono-from' AND deleted_at IS NOT NULL", 1);
                yield* tablet.expectCount(
                    "transaction_entries WHERE account_id = (SELECT id FROM accounts WHERE external_id = 'mono-from')",
                    0
                );
                yield* tablet.restore('mono-from');
                yield* settle;
            }

            for (const device of devices) {
                expect(
                    yield* device.column(`SELECT a.external_id || ' ' || i.code AS value FROM transaction_entries e
                    INNER JOIN accounts a ON a.id = e.account_id INNER JOIN instruments i ON i.id = e.base_instrument_id
                    WHERE e.external_id IS NULL AND e.base_amount = e.amount AND e.base_exchange_rate = 1 ORDER BY e.type`)
                ).toEqual(['Spare A USD', 'Spare B EUR']);
                expect(yield* device.column('SELECT exchange_rate AS value FROM transactions')).toEqual([AMOUNT / EDITED_AMOUNT]);
                yield* device.expectState({ balances: [-AMOUNT, EDITED_AMOUNT], pending: 0, outbox: [], hollow: 0 });
                yield* device.expectCount("sync_record WHERE sync_zone = 'WAITING'", 0);
                yield* device.matchesLedger;
            }
        })
    );
}

for (const { name, target, expected, isTabletFirst = false, isSource = false, currency } of [
    { name: 'offline moves of opposite sides of a transfer survive an upload before fetching', target: 'Spare B', expected: 'Spare B' },
    { name: 'the later edit uploads last', target: 'Spare B', expected: 'Spare B', isTabletFirst: true },
    { name: 'the later move of the same side wins', target: 'Spare B', expected: 'mono-to', isSource: true },
    { name: 'moving both sides to one account keeps the later edit', target: 'Spare A', expected: 'mono-to' },
    { name: 'moving to an incompatible currency keeps the later edit', target: 'Spare B', expected: 'mono-to', currency: 'JPY' }
]) {
    it.effect(name, () =>
        Effect.gen(function* () {
            const devices = yield* openOwnDevices(['a1', 'a2']);
            const [phone, tablet] = devices;
            const settle = settleOwnDevices(devices);

            yield* phone.seed.accountPair();
            yield* phone.openAccount('Spare A');
            yield* phone.openAccount('Spare B', currency);
            yield* phone.topUp;
            expect(yield* settle).toBeLessThan(4);

            const moved = yield* tablet.accountId(target);
            const source = yield* phone.accountId('Spare A');
            const side = isSource ? 'from_account_id' : 'to_account_id';
            const [first, second] = isTabletFirst ? [tablet, phone] : devices;

            yield* tablet.run(`UPDATE transactions SET ${side} = ?, updated_by = 'user'`, moved);
            yield* tablet.edit('UPDATE transaction_entries SET account_id = ? WHERE type = ?', moved, isSource ? 'CREDIT' : 'DEBIT');
            expect(yield* tablet.provide(tablet.own.absorb())).toEqual([]);
            yield* TestClock.adjust(1000);
            yield* phone.run("UPDATE transactions SET from_account_id = ?, updated_by = 'user'", source);
            yield* phone.edit("UPDATE transaction_entries SET account_id = ? WHERE type = 'CREDIT'", source);
            yield* first.publish();
            yield* second.publish(100, true);
            expect(yield* settle).toBe(1);

            for (const device of devices) {
                const accounts = yield* device.column(`SELECT e.type || ' ' || a.external_id AS value FROM transaction_entries e
                    INNER JOIN transactions t ON t.id = e.transaction_id INNER JOIN accounts a ON a.id = e.account_id
                    WHERE e.account_id = CASE e.type WHEN 'CREDIT' THEN t.from_account_id ELSE t.to_account_id END ORDER BY 1`);

                expect(accounts).toEqual(['CREDIT Spare A', `DEBIT ${expected}`]);
                yield* device.expectState({ balances: [-AMOUNT, AMOUNT], pending: 0, outbox: [], hollow: 0 });
                yield* device.expectCount("sync_record WHERE sync_zone = 'WAITING'", 0);
                yield* device.matchesLedger;
            }
        })
    );
}

it.effect('a category picked by hand beats a later automatic one', () =>
    Effect.gen(function* () {
        const { phone, tablet, settle } = yield* openOwnFamily;
        const setCategory = (id: number, source: CategorySourceEnum) =>
            `UPDATE transaction_entries SET category_id = ${id}, category_source = '${source}'
            WHERE transaction_id = (SELECT id FROM transactions WHERE external_id = 'tx-expense')`;

        yield* phone.edit(setCategory(3, CategorySourceEnum.USER));
        yield* phone.publish(1, true);
        yield* TestClock.adjust(5000);
        yield* tablet.edit(setCategory(4, CategorySourceEnum.AI));
        yield* settle;
        expect(yield* tablet.categories('tx-expense')).toEqual(yield* phone.categories('tx-expense'));
        expect(yield* tablet.column(`SELECT category_id AS value FROM transaction_entries WHERE category_id IS NOT NULL`)).toEqual([3]);
    })
);

it.effect('two phones make the same transfer offline, and undoing it on one undoes it on both', () =>
    Effect.gen(function* () {
        const { phone, tablet, settle } = yield* openOwnFamily;

        yield* phone.insertMerge('merge-phone', 'tx-expense', 'tx-income');
        yield* TestClock.adjust(1000);
        yield* tablet.insertMerge('merge-tablet', 'tx-expense', 'tx-income');
        yield* settle;
        yield* phone.expectState({ merges: ['TRANSFER_PAIR'], hollow: 0 });
        yield* phone.expectBalances([-AMOUNT, AMOUNT]);
        expect(yield* tablet.state).toEqual(yield* phone.state);
        yield* tablet.undo;
        yield* settle;
        yield* phone.expectState({ merges: [], links: [] });
        yield* phone.expectBalances([-AMOUNT, AMOUNT]);
        expect(yield* tablet.state).toEqual(yield* phone.state);
    })
);

it.effect('a payment deleted on one phone while the other merges it stays deleted, and the rest stands alone', () =>
    Effect.gen(function* () {
        const { phone, tablet, settle } = yield* openOwnFamily;

        yield* phone.insertMerge('merge-phone', 'tx-expense', 'tx-income');
        yield* tablet.remove('tx-expense');
        yield* settle;
        yield* phone.expectState({ merges: [], links: [], hollow: 0 });
        yield* phone.expectBalances([AMOUNT]);
        expect(yield* tablet.state).toEqual(yield* phone.state);
    })
);

it.effect('the family sees a shared account, only its half of a transfer and never the private text', () =>
    Effect.gen(function* () {
        const { phone, partner, shared, hidden, settle, everything, published } = yield* openOwnFamily;
        const texts = `SELECT title || ':' || COALESCE(comment, '') AS value FROM transactions WHERE sync_zone = 'a' AND deleted_at IS NULL`;

        yield* phone.edit(`UPDATE transactions SET comment = 'secret'`);
        yield* phone.share(shared);
        yield* settle;
        yield* partner.expectBalances([-AMOUNT]);
        expect(yield* partner.column(texts)).toEqual([expect.stringContaining('secret')]);
        expect(published()).not.toContain(hidden);
        yield* phone.insertMerge('merge-phone', 'tx-expense', 'tx-income');
        yield* phone.run(
            `UPDATE transaction_entries SET exchange_rate = 0.0243, operation_amount = 2430243, base_amount = 2430244 WHERE sync_id = 'merge-phone-CREDIT'`
        );
        yield* phone.run(`UPDATE transactions SET external_source = 'MONOBANK' WHERE sync_id = 'merge-phone'`);
        yield* settle;
        yield* partner.expectBalances([-AMOUNT]);
        expect(yield* partner.column(texts)).toEqual([':']);
        expect(published()).not.toContain('0.0243');
        expect(published()).not.toContain('243024');
        expect(everything()).not.toContain('MONOBANK');
        expect(published()).not.toContain(hidden);
        expect(everything()).not.toContain('secret');
        yield* phone.share(shared, false);
        yield* settle;
        yield* partner.expectCount(`transactions WHERE sync_zone = 'a'`, 0);
        yield* partner.expectCount(`accounts WHERE sync_zone = 'a'`, 0);
    })
);

it.effect('a phone that missed the un-share does not publish again', () =>
    Effect.gen(function* () {
        const { phone, tablet, shared, settle, published } = yield* openOwnFamily;

        yield* phone.share(shared);
        yield* settle;
        yield* phone.share(shared, false);
        yield* phone.edit(`UPDATE transactions SET comment = 'secret'`);
        yield* phone.publish(1);
        yield* tablet.edit(`UPDATE transactions SET comment = 'late secret'`);
        yield* tablet.publish();
        yield* expectNeverPublished(published, settle, 'secret');
    })
);

it.effect('who leaves keeps their books, disappears for the others, and shares nothing after joining again', () =>
    Effect.gen(function* () {
        const { phone, tablet, partner, family, shared, settle, everything } = yield* openOwnFamily;

        yield* partner.seed.account({ title: 'Partner', externalId: 'partner' });
        yield* settle;

        const [account] = yield* partner.column<string>(`SELECT sync_id AS value FROM accounts WHERE sync_zone = 'personal'`);

        yield* partner.share(account);
        yield* phone.share(shared);
        yield* settle;
        yield* tablet.expectCount(`accounts WHERE sync_zone = 'b'`, 1);
        yield* partner.leave;
        yield* settleOwnDevices([phone, tablet]);
        yield* tablet.expectCount(`accounts WHERE sync_zone = 'b'`, 0);
        yield* partner.expectCount(`accounts WHERE sync_zone = 'a'`, 0);
        yield* partner.expectCount(`accounts WHERE sync_zone = 'personal'`, 1);
        yield* partner.join(family);
        yield* settle;
        yield* tablet.expectCount(`accounts WHERE sync_zone = 'b'`, 0);
        yield* partner.expectCount(`accounts WHERE sync_zone = 'a'`, 1);
        expect(everything()).not.toContain(account);
    })
);

it.effect('two phones pair the same income with different expenses: one pair holds, the other expense stands alone', () =>
    Effect.gen(function* () {
        const { phone, tablet, settle } = yield* openOwnFamily;

        yield* phone.bank('tx-expense-2', { seconds: 9 });
        yield* settle;
        yield* phone.insertMerge('merge-phone', 'tx-expense', 'tx-income');
        yield* tablet.insertMerge('merge-tablet', 'tx-expense-2', 'tx-income');
        yield* settle;
        yield* phone.expectState({ merges: ['TRANSFER_PAIR'], hollow: 0 });
        yield* phone.expectBalances([-2 * AMOUNT, AMOUNT]);
        expect(yield* tablet.state).toEqual(yield* phone.state);
    })
);

it.effect('two phones fold a double the other way round: one payment is left', () =>
    Effect.gen(function* () {
        const { phone, tablet, settle } = yield* openOwnFamily;

        yield* foldBothWays(phone, tablet, settle);
        yield* phone.expectBalances([-AMOUNT, AMOUNT]);
        yield* phone.expectState({ hollow: 0, merges: ['MANUAL_EXPENSE_DUPLICATE'] });
        expect(yield* tablet.state).toEqual(yield* phone.state);
    })
);

it.effect('a private note waits while the un-share before it is not uploaded yet', () =>
    Effect.gen(function* () {
        const { phone, tablet, shared, hidden, settle, published } = yield* openOwnFamily;

        yield* phone.share(shared);
        yield* settle;
        yield* tablet.share(hidden);
        yield* tablet.publish();
        yield* phone.share(shared, false);
        yield* phone.edit(`UPDATE transactions SET comment = 'secret' WHERE external_id = 'tx-expense'`);
        yield* phone.publish(Number.MAX_SAFE_INTEGER, true);
        yield* tablet.publish();
        yield* expectNeverPublished(published, settle, 'secret');
    })
);

it.effect('a payment that arrives before its account waits for it', () =>
    Effect.gen(function* () {
        const { phone, tablet, settle } = yield* openOwnFamily;

        yield* phone.openAccount('late');
        yield* phone.edit(`UPDATE accounts SET sync_zone = 'personal' WHERE external_id = 'late'`);
        yield* publishBeforeAccount(phone, phone.move('tx-expense', 'late'));
        yield* tablet.fetchOwn(1);
        yield* tablet.fetchOwn(1);
        yield* tablet.expectBalances([-AMOUNT, AMOUNT]);
        yield* settle;
        yield* tablet.expectState({ pending: 0 });
        expect(yield* tablet.state).toEqual(yield* phone.state);
    })
);

it.effect('an account shared again after half of its un-share was uploaded comes back with its payments', () =>
    Effect.gen(function* () {
        const { phone, partner, shared, settle } = yield* openOwnFamily;

        yield* phone.share(shared);
        yield* settle;
        yield* phone.share(shared, false);
        expect(yield* phone.publish(2)).toBe(2);
        yield* partner.fetch;
        expect(phone.zone.records.get('sharing')?.record.doc[shared]?.[0]).toEqual({});
        expect(yield* phone.provide(phone.copies.findUploads(10, () => true))).toHaveLength(1);
        yield* phone.share(shared);
        yield* settle;
        yield* partner.expectBalances([-AMOUNT]);
    })
);

it.effect('a new membership empties the copies of the old one', () =>
    Effect.gen(function* () {
        const { phone, partner, family, shared, settle, everything } = yield* openOwnFamily;

        yield* phone.share(shared);
        yield* settle;
        expect(everything()).toContain('expense');
        family.remove('a/member');
        yield* settle;
        expect(everything()).not.toContain('expense');
        yield* partner.expectCount(`accounts WHERE sync_zone = 'a'`, 0);
    })
);

it.effect('a category that has not arrived yet is not taken for a removed one', () =>
    Effect.gen(function* () {
        const { phone, tablet, settle } = yield* openOwnFamily;

        yield* phone.run(
            `INSERT INTO categories (title, icon, sync_id, sync_zone) SELECT 'Mine', icon, 'mine', 'personal' FROM categories LIMIT 1`
        );
        yield* phone.edit(
            `UPDATE transaction_entries SET category_id = (SELECT id FROM categories WHERE sync_id = 'mine'), category_source = 'USER'`
        );
        yield* settle;
        yield* tablet.editAmount('tx-expense');
        yield* tablet.edit(`UPDATE transactions SET comment = 'lunch', updated_by = 'user' WHERE external_id = 'tx-expense'`);
        yield* settle;
        expect(yield* phone.categories('tx-expense')).toEqual(['Mine USER']);
        yield* phone.expectAmounts('tx-expense', [EDITED_AMOUNT]);
    })
);

it.effect('a dividend on a shared account does not name the private fund it comes from', () =>
    Effect.gen(function* () {
        const { phone, partner, shared, settle, everything } = yield* openOwnFamily;

        yield* phone.share(shared);
        yield* phone.edit(
            `UPDATE transactions SET title = 'Secret fund', fund_account_id = (SELECT id FROM accounts WHERE external_id = 'mono-to')
            WHERE external_id = 'tx-expense'`
        );
        yield* settle;
        yield* partner.expectBalances([-AMOUNT]);
        expect(everything()).not.toContain('Secret fund');
    })
);
