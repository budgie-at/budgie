import { makeTestDatabase, makeTestDbLayer } from '@budgie-at/test-kit';
import { Db, PERSONAL_SYNC_ZONE, SyncRecordTypeEnum } from '@budgie/contracts';
import { expect, it } from '@effect/vitest';
import * as Arr from 'effect/Array';
import * as Effect from 'effect/Effect';

import { SyncAccountBalanceRefresher } from '../src/apply/service/sync-account-balance-refresher.service';
import { SyncApplyService } from '../src/apply/service/sync-apply.service';
import { SYNC_RECORD_DEFINITIONS } from '../src/mapping/constant/sync-record-definitions.constant';
import { SYNC_RECORD_SCHEMA_VERSION } from '../src/mapping/constant/sync-record-schema-version.constant';

const KNOWN = ['first', 'odd', 'last'];
const EDITED_AT = 1_790_000_900_000;

const toEntry = (recordName: string) => ({ syncId: `${recordName}-entry`, type: 'CREDIT', accountSyncId: 'cash', amount: 5 });

const toTags = (recordName: string) => [{ syncId: `${recordName}-tag`, tagSyncId: 'trip', source: 'USER' }];

const toRecord = (recordName: string, fields: object = {}, entries: readonly object[] = [toEntry(recordName)]) => ({
    systemFields: null,
    record: {
        recordType: SyncRecordTypeEnum.TRANSACTION,
        recordName,
        zone: PERSONAL_SYNC_ZONE,
        schemaVersion: SYNC_RECORD_SCHEMA_VERSION,
        encryptedFields: {
            type: 'EXPENSE',
            title: recordName,
            comment: '',
            exchangeRate: 1,
            operatedAt: 1_790_000_000_000,
            entries: JSON.stringify(entries),
            tags: JSON.stringify(toTags(recordName)),
            ...fields
        }
    }
});

const toEdit = (recordName: string, fields: object = {}, entryFields: object = {}) =>
    toRecord(recordName, { title: `${recordName} edited`, comment: 'new', updatedAt: EDITED_AT, updatedBy: 'user', ...fields }, [
        { ...toEntry(recordName), categorySyncId: 'food', categorySource: 'AI', updatedAt: EDITED_AT, ...entryFields }
    ]);

const run = (statements: readonly string[]) =>
    Effect.flatMap(Db, ({ $client }) => Effect.forEach(statements, statement => $client.unsafe(statement), { discard: true }));

const rowsOf = (statement: string) => Effect.flatMap(Db, ({ $client }) => $client.unsafe(statement));

const applyEdits = (
    records: readonly ReturnType<typeof toRecord>[],
    prepared: readonly string[] = [],
    known: readonly string[] = [...KNOWN, 'holder']
) =>
    Effect.gen(function* () {
        const { $client } = yield* Db;
        const { apply } = yield* SyncApplyService;
        const statements: string[] = [];

        yield* run([
            'DROP TRIGGER IF EXISTS spoil',
            'UPDATE sync_apply_state SET is_applying = 1',
            ...['debt_events', 'transaction_entries', 'transactions', 'accounts', 'tags', 'sync_outbox', 'sync_pending', 'sync_record'].map(
                table => `DELETE FROM ${table}`
            ),
            `DELETE FROM categories WHERE sync_id = 'food'`,
            `INSERT INTO accounts (title, title_search, type, instrument_id, sync_id, sync_zone) VALUES ('Cash', 'cash', 'CASH', 1, 'cash', 'personal'), ('Card', 'card', 'CASH', 1, 'card', 'personal')`,
            `INSERT INTO categories (title, title_search, icon, sync_id, sync_zone) VALUES ('Food', 'food', 'Home', 'food', 'personal')`,
            `INSERT INTO tags (title, title_search, sync_id, sync_zone) VALUES ('Trip', 'trip', 'trip', 'personal'), ('Other', 'other', 'other', 'personal')`
        ]);
        yield* apply({ records: known.map(name => toRecord(name)), deletions: [] }, true);
        yield* run(['UPDATE sync_apply_state SET is_applying = 1', ...prepared]);

        const observed = yield* makeTestDatabase($client, statement => statements.push(statement));
        const outcome = yield* apply({ records, deletions: [] }, true).pipe(Effect.provideService(Db, observed));
        const rowsPerUpdateOf = (table: string) =>
            statements
                .filter(statement => statement.startsWith(`UPDATE "${table}"`) && statement.includes(') edits WHERE'))
                .map(statement => statement.split('), (').length);

        const rollbacks = statements.filter(statement => statement.startsWith('ROLLBACK TO'));

        return { outcome, statements, rowsPerUpdateOf, rollbackCount: rollbacks.length };
    }).pipe(Effect.provide(SyncApplyService.layer), Effect.provideService(SyncAccountBalanceRefresher, { refresh: () => Effect.void }));

const idOf = (name: string) => `(SELECT id FROM transactions WHERE sync_id = '${name}')`;

const EDITED_ROWS = `SELECT t.sync_id AS name, t.title, t.comment, t.updated_at AS updatedAt, t.updated_by AS updatedBy, t.operated_at AS operatedAt,
        e.amount, e.kind, e.exchange_rate AS rate, e.sequence, e.category_source AS source, e.updated_at AS entryUpdatedAt, a.title AS account, c.title AS category, g.source AS tagSource
    FROM transactions t INNER JOIN transaction_entries e ON e.transaction_id = t.id INNER JOIN accounts a ON a.id = e.account_id
    LEFT JOIN categories c ON c.id = e.category_id INNER JOIN transaction_tags g ON g.transaction_id = t.id WHERE t.sync_id <> 'holder' ORDER BY t.id`;

const editedRow = (name: string) => ({
    name,
    title: `${name} edited`,
    comment: 'new',
    updatedAt: EDITED_AT / 1000,
    updatedBy: 'user',
    operatedAt: 1_790_000_000,
    amount: 5,
    kind: 'PRIMARY',
    rate: 1,
    sequence: 0,
    source: 'AI',
    entryUpdatedAt: EDITED_AT / 1000,
    account: 'Cash',
    category: 'Food',
    tagSource: 'USER'
});

it.layer(makeTestDbLayer(null), { excludeTestServices: true })('sync plain edit', it => {
    it.effect('writes every edited value in one update per table and saves the records', () =>
        Effect.gen(function* () {
            const { outcome, rowsPerUpdateOf, rollbackCount } = yield* applyEdits(KNOWN.map(name => toEdit(name)));

            expect(rollbackCount).toBe(0);
            expect(rowsPerUpdateOf('transactions')).toEqual([3]);
            expect(rowsPerUpdateOf('transaction_entries')).toEqual([3]);
            expect(yield* rowsOf(EDITED_ROWS)).toEqual(KNOWN.map(editedRow));
            expect(outcome.touched).toEqual({ Transaction: [...KNOWN].sort() });
            expect(outcome.touchedRows).toEqual({
                transactions: [...KNOWN].sort(),
                transaction_entries: KNOWN.map(name => `${name}-entry`).sort()
            });
            expect(yield* rowsOf(`SELECT id FROM accounts WHERE title = 'Cash'`)).toEqual(outcome.accountIds.map(id => ({ id })));
            expect(
                yield* rowsOf(`SELECT sync_id FROM sync_record WHERE json_extract(payload, '$.encryptedFields.comment') = 'new'`)
            ).toHaveLength(3);
            expect(yield* rowsOf('SELECT * FROM sync_outbox')).toEqual([]);
        })
    );

    it.effect.each([
        {
            name: 'waiting to upload',
            statement: `INSERT INTO sync_outbox (record_type, sync_id, sync_zone, operation) VALUES ('Transaction', 'odd', 'personal', 'SAVE')`
        },
        {
            name: 'on hold',
            statement: `INSERT INTO sync_pending (record_type, sync_id, sync_zone, missing_record_type, missing_sync_id, payload) VALUES ('Transaction', 'odd', 'personal', 'accounts', 'unknown', '{}')`
        },
        {
            name: 'last synced as part of a merge',
            statement: `UPDATE sync_record SET payload = json_set(payload, '$.encryptedFields.consolidationParentTransactionSyncId', 'merge') WHERE sync_id = 'odd'`
        },
        {
            name: 'lending an entry to another transaction',
            statement: `UPDATE transaction_entries SET original_transaction_id = ${idOf('odd')} WHERE sync_id = 'holder-entry'`
        },
        {
            name: 'with a rejected group',
            statement: `INSERT INTO transaction_rejected_groups (transaction_id, member_sync_ids, transfer_member_sync_ids) VALUES (${idOf('odd')}, '["other"]', '[]')`
        },
        {
            name: 'with a receipt',
            statement: `INSERT INTO transaction_receipts (transaction_id, fingerprint, scanned_at) VALUES (${idOf('odd')}, 'receipt', 1)`
        },
        {
            name: 'with a debt event',
            statement: `INSERT INTO debt_events (debt_account_id, transaction_id, direction, source, amount, operated_at) SELECT id, ${idOf('odd')}, 'OPEN', 'MANUAL', 1, 1 FROM accounts WHERE sync_id = 'cash'`
        },
        { name: 'marked as not a refund', statement: `UPDATE transactions SET refund_auto_pair_disabled = 1 WHERE sync_id = 'odd'` },
        { name: 'missing a tag here', statement: `DELETE FROM transaction_tags WHERE sync_id = 'odd-tag'` },
        {
            name: 'with an extra tag here',
            statement: `INSERT INTO transaction_tags (transaction_id, tag_id, sync_id, sync_zone) SELECT ${idOf('odd')}, id, 'extra', 'personal' FROM tags WHERE sync_id = 'other'`
        }
    ])('applies an edit of a transaction $name one by one', ({ statement }) =>
        Effect.gen(function* () {
            const { rowsPerUpdateOf } = yield* applyEdits(
                KNOWN.map(name => toEdit(name)),
                [statement]
            );

            expect(rowsPerUpdateOf('transactions')).toEqual([1, 1]);
        })
    );

    it.effect.each([
        { name: 'the amount', edit: toEdit('odd', {}, { amount: 6 }) },
        { name: 'the account', edit: toEdit('odd', {}, { accountSyncId: 'card' }) },
        { name: 'the entry type', edit: toEdit('odd', {}, { type: 'DEBIT' }) },
        { name: 'the entry id', edit: toEdit('odd', {}, { syncId: 'other-entry' }) },
        { name: 'the date', edit: toEdit('odd', { operatedAt: 1_790_000_500_000 }) },
        { name: 'the type', edit: toEdit('odd', { type: 'INCOME' }) },
        { name: 'the source of a tag', edit: toEdit('odd', { tags: JSON.stringify([{ ...toTags('odd')[0], source: 'RULE' }]) }) },
        { name: 'the list of tags', edit: toEdit('odd', { tags: '[]' }) },
        { name: 'the refund marker', edit: toEdit('odd', { refundAutoPairDisabled: true }) },
        { name: 'the paying account to an unknown one', edit: toEdit('odd', { fromAccountSyncId: 'unknown' }) },
        { name: 'the category to an unknown one', edit: toEdit('odd', {}, { categorySyncId: 'unknown' }) }
    ])('applies an edit that changes $name one by one', ({ edit }) =>
        Effect.gen(function* () {
            const { rowsPerUpdateOf } = yield* applyEdits([toEdit('first'), edit, toEdit('last')]);

            expect(rowsPerUpdateOf('transactions')).toEqual([1, 1]);
        })
    );

    it.effect.each([
        {
            name: 'pending status',
            spoil: `INSERT INTO sync_pending (sync_zone, sync_id, record_type, missing_record_type, missing_sync_id, payload)
                VALUES ('personal', 'first', 'Transaction', 'accounts', 'missing', '{}')`
        },
        {
            name: 'merge status',
            spoil: `UPDATE sync_record SET payload = json_set(payload, '$.encryptedFields.consolidationParentTransactionSyncId', 'merge') WHERE sync_id = 'first'`
        },
        { name: 'title', spoil: `UPDATE transactions SET title = 'spoiled' WHERE id = NEW.transaction_id` },
        { name: 'comment', spoil: `UPDATE transactions SET comment = 'spoiled' WHERE sync_id = 'last'` },
        { name: 'date', spoil: `UPDATE transactions SET operated_at = 1 WHERE id = NEW.transaction_id` },
        { name: 'amount', spoil: `UPDATE transaction_entries SET amount = 6 WHERE id = NEW.id` },
        { name: 'omitted entry kind', spoil: `UPDATE transaction_entries SET kind = 'DEBT_SETTLEMENT' WHERE id = NEW.id` },
        { name: 'omitted exchange rate', spoil: `UPDATE transaction_entries SET exchange_rate = 9 WHERE id = NEW.id` },
        { name: 'omitted sequence', spoil: `UPDATE transaction_entries SET sequence = 7 WHERE sync_id = 'last-entry'` },
        { name: 'account', spoil: `UPDATE transaction_entries SET account_id = account_id + 1 WHERE id = NEW.id` },
        { name: 'category', spoil: `UPDATE transaction_entries SET category_id = NULL WHERE id = NEW.id` },
        { name: 'tag', spoil: `UPDATE transaction_tags SET source = 'RULE' WHERE transaction_id = NEW.transaction_id` },
        { name: 'list of tags', spoil: `DELETE FROM transaction_tags WHERE transaction_id = NEW.transaction_id` },
        {
            name: 'list of receipts',
            spoil: `INSERT INTO transaction_receipts (transaction_id, fingerprint, scanned_at) VALUES (NEW.transaction_id, 'receipt', 1)`
        }
    ])('applies a run one by one when a written $name differs from its record, and uploads nothing', ({ spoil }) =>
        Effect.gen(function* () {
            const { rowsPerUpdateOf, rollbackCount } = yield* applyEdits(
                KNOWN.map(name => toEdit(name)),
                [
                    `CREATE TEMP TRIGGER spoil AFTER UPDATE ON transaction_entries
                    WHEN NEW.sync_id = 'first-entry' AND (SELECT title FROM transactions WHERE sync_id = 'last') = 'last edited' BEGIN ${spoil}; END`
                ]
            );

            expect(rollbackCount).toBe(1);
            expect(rowsPerUpdateOf('transactions')).toEqual([3]);
            expect(yield* rowsOf(EDITED_ROWS)).toEqual(KNOWN.map(editedRow));
            expect(yield* rowsOf('SELECT * FROM sync_outbox')).toEqual([]);
        })
    );

    it.effect('checks the previous merge status even when an incoming title contains TransactionSyncId', () =>
        Effect.gen(function* () {
            const { rowsPerUpdateOf, rollbackCount } = yield* applyEdits(KNOWN.map(name => toEdit(name, { title: 'TransactionSyncId' })));

            expect(rowsPerUpdateOf('transactions')).toEqual([3]);
            expect(rollbackCount).toBe(0);
        })
    );

    it.effect('retries when a title edit silently leaves the old sync record', () =>
        Effect.gen(function* () {
            const { rollbackCount } = yield* applyEdits(
                KNOWN.map(name => toRecord(name, { title: `${name} edited` })),
                [
                    `CREATE TEMP TRIGGER spoil BEFORE UPDATE ON sync_record
                WHEN NEW.sync_id = 'first' AND (SELECT title FROM transactions WHERE sync_id = 'last') = 'last edited'
                BEGIN SELECT RAISE(IGNORE); END`
                ]
            );

            expect(
                yield* rowsOf(`SELECT json_extract(payload, '$.encryptedFields.title') AS title FROM sync_record WHERE sync_id = 'first'`)
            ).toEqual([{ title: 'first edited' }]);
            expect(rollbackCount).toBe(1);
            expect(yield* rowsOf('SELECT * FROM sync_outbox')).toEqual([]);
        })
    );

    it.effect('keeps the values an older record leaves out', () =>
        Effect.gen(function* () {
            const { rowsPerUpdateOf, rollbackCount } = yield* applyEdits(
                KNOWN.map(name => toEdit(name)),
                [`UPDATE transaction_entries SET kind = 'DEBT_SETTLEMENT', exchange_rate = 0.75, sequence = 2`]
            );

            expect(rollbackCount).toBe(0);
            expect(rowsPerUpdateOf('transactions')).toEqual([3]);
            expect(yield* rowsOf(EDITED_ROWS)).toEqual(
                KNOWN.map(name => ({ ...editedRow(name), kind: 'DEBT_SETTLEMENT', rate: 0.75, sequence: 2 }))
            );
        })
    );

    it.effect('reads every synced child table before it edits transactions together', () =>
        Effect.gen(function* () {
            const { statements } = yield* applyEdits(KNOWN.map(name => toEdit(name)));
            const beforeUpdate = statements.slice(
                0,
                statements.findIndex(statement => statement.includes(') edits WHERE'))
            );

            expect(
                SYNC_RECORD_DEFINITIONS[SyncRecordTypeEnum.TRANSACTION].children
                    .map(({ descriptor }) => descriptor.tableName)
                    .filter(table => !beforeUpdate.some(statement => statement.startsWith(`SELECT rowid AS localRowId, * FROM "${table}"`)))
            ).toEqual([]);
        })
    );

    it.effect('never edits a transaction of another zone with the same name', () =>
        Effect.gen(function* () {
            yield* applyEdits(
                [toEdit('odd')],
                [
                    `INSERT INTO transactions (type, title, operated_at, exchange_rate, sync_id, sync_zone) VALUES ('EXPENSE', 'shared', 1, 1, 'odd', 'household')`
                ]
            );

            expect(yield* rowsOf(`SELECT title FROM transactions WHERE sync_id = 'odd' ORDER BY id`)).toEqual([
                { title: 'odd edited' },
                { title: 'shared' }
            ]);
        })
    );

    it.effect('updates at most two hundred rows at once', () =>
        Effect.gen(function* () {
            const names = Arr.makeBy(250, index => `many-${index}`);
            const { rowsPerUpdateOf } = yield* applyEdits(
                names.map(name => toEdit(name)),
                [],
                names
            );

            expect(rowsPerUpdateOf('transactions')).toEqual([200, 50]);
            expect(rowsPerUpdateOf('transaction_entries')).toEqual([200, 50]);
            expect(yield* rowsOf(EDITED_ROWS)).toEqual(names.map(editedRow));
        })
    );

    it.effect('keeps the last of two edits of one transaction in a batch', () =>
        Effect.gen(function* () {
            yield* applyEdits([toEdit('first', { title: 'earlier' }), toEdit('odd'), toEdit('first'), toEdit('last')]);

            expect(yield* rowsOf(EDITED_ROWS)).toEqual(KNOWN.map(editedRow));
        })
    );
});
