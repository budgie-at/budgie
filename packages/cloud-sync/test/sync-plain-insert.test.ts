import { makeTestDatabase, makeTestDbLayer } from '@budgie-at/test-kit';
import { Db, HOUSEHOLD_SYNC_ZONE, PERSONAL_SYNC_ZONE, SyncRecordTypeEnum } from '@budgie/contracts';
import { expect, it } from '@effect/vitest';
import * as Arr from 'effect/Array';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { SyncAccountBalanceRefresher } from '../src/apply/service/sync-account-balance-refresher.service';
import { SyncApplyService } from '../src/apply/service/sync-apply.service';
import { SYNC_RECORD_SCHEMA_VERSION } from '../src/mapping/constant/sync-record-schema-version.constant';

import type { SyncIncomingRecordInterface } from '../src/apply/interface/sync-incoming-record.interface';

const applyLayer = SyncApplyService.layer.pipe(
    Layer.provide(Layer.succeed(SyncAccountBalanceRefresher, SyncAccountBalanceRefresher.of({ refresh: () => Effect.void })))
);

const incoming = (recordName: string, fields: Readonly<Record<string, unknown>> = {}, zone: string = PERSONAL_SYNC_ZONE) => ({
    systemFields: null,
    record: {
        recordType: SyncRecordTypeEnum.TRANSACTION,
        recordName,
        zone,
        schemaVersion: SYNC_RECORD_SCHEMA_VERSION,
        encryptedFields: {
            type: 'EXPENSE',
            title: recordName,
            exchangeRate: 1,
            operatedAt: 1_790_000_000_000,
            entries: JSON.stringify([entry(recordName)]),
            tags: JSON.stringify([{ syncId: `${recordName}-tag`, tagSyncId: 'trip' }]),
            ...fields
        }
    }
});

const entry = (recordName: string, fields: Readonly<Record<string, unknown>> = {}) => ({
    syncId: `${recordName}-entry`,
    type: 'CREDIT',
    accountSyncId: 'cash',
    amount: 5,
    ...fields
});

const withEntry = (fields: Readonly<Record<string, unknown>>) => ({ entries: JSON.stringify([entry('odd', fields)]) });

const debtEvent = (transactionSyncId: string) => ({
    systemFields: null,
    record: {
        ...incoming('debt-event').record,
        recordType: SyncRecordTypeEnum.DEBT_EVENT,
        encryptedFields: { debtAccountSyncId: 'cash', transactionSyncId, direction: 'OPEN', source: 'MANUAL', amount: 5 }
    }
});

const read = (statement: string) => Effect.flatMap(Db, ({ $client }) => $client.unsafe(statement));

const applyRecords = (records: readonly SyncIncomingRecordInterface[], prepared: readonly string[] = []) =>
    Effect.gen(function* () {
        const { $client } = yield* Db;
        const statements: string[] = [];

        for (const statement of [
            `DROP TRIGGER IF EXISTS spoil_entry`,
            `UPDATE sync_apply_state SET is_applying = 1`,
            `DELETE FROM transactions`,
            `DELETE FROM accounts`,
            `DELETE FROM tags`,
            `INSERT INTO accounts (title, title_search, type, instrument_id, sync_id, sync_zone) VALUES ('Cash', 'cash', 'CASH', 1, 'cash', 'personal')`,
            `INSERT INTO tags (title, title_search, sync_id, sync_zone) VALUES ('Trip', 'trip', 'trip', 'personal')`,
            `INSERT INTO transactions (type, title, operated_at, exchange_rate, sync_id, sync_zone) VALUES ('EXPENSE', 'here', 1, 1, 'here', 'personal')`,
            `DELETE FROM sync_outbox`,
            `DELETE FROM sync_pending`,
            `DELETE FROM sync_record`,
            ...prepared
        ]) {
            yield* $client.unsafe(statement);
        }

        const observed = yield* makeTestDatabase($client, statement => statements.push(statement));
        const service = yield* SyncApplyService;

        yield* service.apply({ records, deletions: [] }, true).pipe(Effect.provideService(Db, observed));

        const rowsPerInsertOf = (table: string) =>
            statements
                .filter(
                    statement => statement.startsWith(`INSERT INTO "${table}"`) && statement.endsWith('RETURNING rowid AS localRowId, *')
                )
                .map(statement => statement.split('), (').length);

        return {
            rowsPerInsertOf,
            bulkCount: Arr.reduce(rowsPerInsertOf('transactions'), 0, (total, count) => total + count),
            rollbackCount: statements.filter(statement => statement.startsWith('ROLLBACK TO')).length
        };
    }).pipe(Effect.provide(applyLayer));

const here = `(SELECT id FROM transactions WHERE sync_id = 'here')`;
const cash = `(SELECT id FROM accounts WHERE sync_id = 'cash')`;

const RESTORED_ROWS = `SELECT t.sync_id AS name, t.sync_zone AS zone, t.title, t.comment, t.operated_at AS operatedAt, t.created_at > 1 AS isDated,
        e.sync_id AS entry, e.kind, e.exchange_rate AS rate, e.amount, e.base_amount AS base, e.sequence, e.created_at > 1 AS isEntryDated,
        g.sync_id AS tag, g.source, g.is_primary AS isPrimary
    FROM transactions t LEFT JOIN transaction_entries e ON e.transaction_id = t.id LEFT JOIN transaction_tags g ON g.transaction_id = t.id
    WHERE t.sync_id <> 'here' ORDER BY t.id`;

const restoredRow = (name: string, zone: string = PERSONAL_SYNC_ZONE) => ({
    name,
    zone,
    title: name,
    comment: '',
    operatedAt: 1_790_000_000,
    isDated: 1,
    entry: `${name}-entry`,
    kind: 'PRIMARY',
    rate: 1,
    amount: 5,
    base: null,
    sequence: 0,
    isEntryDated: 1,
    tag: `${name}-tag`,
    source: 'USER',
    isPrimary: 0
});

const childless = { entries: '[]', tags: '[]' };
const childlessRow = {
    entry: null,
    kind: null,
    rate: null,
    amount: null,
    sequence: null,
    isEntryDated: null,
    tag: null,
    source: null,
    isPrimary: null
};

it.layer(makeTestDbLayer(null), { excludeTestServices: true })('sync plain insert', it => {
    it.effect.each([
        { name: 'moved to another zone', fields: { movedTo: HOUSEHOLD_SYNC_ZONE } },
        { name: 'moved from another zone', fields: { movedFrom: HOUSEHOLD_SYNC_ZONE } },
        { name: 'deleted', fields: { deletedAt: 1_790_000_000_000 } },
        { name: 'a merge', fields: { consolidationType: 'REFUND' } },
        { name: 'part of a merge', fields: { consolidationParentTransactionSyncId: 'merge' } },
        { name: 'holding an entry of another transaction', fields: withEntry({ originalTransactionSyncId: 'here' }) },
        { name: 'a yield', fields: { yieldKind: 'INTEREST' } },
        { name: 'naming a yield source', fields: { yieldSourceAccountSyncId: 'cash' } },
        { name: 'split between zones', fields: { linkId: 'link', legCount: 0 } },
        { name: 'repeating a row id', fields: { entries: JSON.stringify([entry('odd'), entry('odd')]) } },
        { name: 'carrying a receipt', fields: { receipts: JSON.stringify([{ syncId: 'receipt', fingerprint: 'a', scannedAt: 1 }]) } },
        { name: 'missing its category', fields: withEntry({ categorySyncId: 'unknown' }) },
        { name: 'in an unknown currency', fields: withEntry({ baseInstrumentCode: 'UNKNOWN' }) },
        { name: 'in an unknown zone', zone: 'other' }
    ])('applies a transaction $name one by one', ({ fields, zone }) =>
        Effect.gen(function* () {
            const { bulkCount } = yield* applyRecords([incoming('first'), incoming('odd', fields, zone), incoming('last')]);

            expect(bulkCount).toBe(2);
        })
    );

    it.effect.each([
        {
            table: 'transactions',
            statement: `INSERT INTO transactions (type, title, operated_at, exchange_rate, sync_id, sync_zone) VALUES ('EXPENSE', '', 1, 1, 'odd', 'household')`
        },
        {
            table: 'transaction_entries',
            statement: `INSERT INTO transaction_entries (type, account_id, transaction_id, amount, sync_id, sync_zone) VALUES ('CREDIT', ${cash}, ${here}, 1, 'odd-entry', 'household')`
        },
        {
            table: 'transaction_tags',
            statement: `INSERT INTO transaction_tags (transaction_id, tag_id, sync_id, sync_zone) SELECT ${here}, id, 'odd-tag', 'household' FROM tags`
        },
        {
            table: 'sync_outbox',
            statement: `INSERT INTO sync_outbox (record_type, sync_id, sync_zone, operation) VALUES ('Transaction', 'odd', 'household', 'DELETE')`
        },
        {
            table: 'sync_pending',
            statement: `INSERT INTO sync_pending (record_type, sync_id, sync_zone, missing_record_type, missing_sync_id, payload) VALUES ('Transaction', 'odd', 'household', 'accounts', 'unknown', '{}')`
        },
        {
            table: 'sync_record',
            statement: `INSERT INTO sync_record (record_type, sync_id, sync_zone) VALUES ('Transaction', 'odd', 'household')`
        }
    ])('applies a transaction already named in $table one by one', ({ statement }) =>
        Effect.gen(function* () {
            const { bulkCount } = yield* applyRecords(
                ['first', 'odd', 'last'].map(name => incoming(name)),
                [statement]
            );

            expect(bulkCount).toBe(2);
        })
    );

    it.effect('never inserts two zones of one transaction together', () =>
        Effect.gen(function* () {
            const { bulkCount } = yield* applyRecords([
                incoming('first'),
                incoming('odd'),
                incoming('odd', {}, HOUSEHOLD_SYNC_ZONE),
                incoming('last')
            ]);

            expect(bulkCount).toBe(3);
        })
    );

    it.effect('keeps every value when records carry different fields', () =>
        Effect.gen(function* () {
            const { bulkCount, rollbackCount } = yield* applyRecords([
                incoming('older'),
                incoming('newer', { comment: 'kept' }),
                incoming('coded', withEntry({ syncId: 'coded-entry', sequence: 3 })),
                incoming('Café 🍏', {
                    exchangeRate: 1.0825,
                    operatedAt: 1_790_000_000_999,
                    refundAutoPairDisabled: true,
                    ...withEntry({ syncId: 'rated-entry', amount: 9_007_199_254_740_991, baseAmount: 0, baseExchangeRate: 0.1 })
                })
            ]);
            const rows = yield* read(
                `SELECT t.title, t.comment, e.sequence FROM transactions t INNER JOIN transaction_entries e ON e.transaction_id = t.id ORDER BY t.id`
            );

            expect(bulkCount).toBe(4);
            expect(rollbackCount).toBe(0);
            expect(rows).toEqual([
                { title: 'older', comment: '', sequence: 0 },
                { title: 'newer', comment: 'kept', sequence: 0 },
                { title: 'coded', comment: '', sequence: 3 },
                { title: 'Café 🍏', comment: '', sequence: 0 }
            ]);
        })
    );

    it.effect('inserts at most fifty rows at once, whether or not they name an account', () =>
        Effect.gen(function* () {
            const records = Arr.makeBy(120, index => incoming(`many-${index}`, index % 2 === 0 ? { fromAccountSyncId: 'cash' } : {}));
            const { rowsPerInsertOf } = yield* applyRecords(records);

            expect(rowsPerInsertOf('transactions')).toEqual([50, 50, 20]);
            expect(rowsPerInsertOf('transaction_entries')).toEqual([50, 50, 20]);
            expect(rowsPerInsertOf('transaction_tags')).toEqual([50, 50, 20]);
        })
    );

    it.effect('keeps the order of the batch around a transaction applied one by one', () =>
        Effect.gen(function* () {
            const names = ['first', 'second', 'odd', 'third'];
            const { rowsPerInsertOf } = yield* applyRecords(
                names.map(name => incoming(name, name === 'odd' ? { yieldKind: 'INTEREST' } : {}))
            );

            expect(rowsPerInsertOf('transactions')).toEqual([2, 1]);
            expect(yield* read(`SELECT title FROM transactions WHERE title <> 'here' ORDER BY id`)).toEqual(
                names.map(title => ({ title }))
            );
        })
    );

    it.effect('attaches a debt event that came before its transaction', () =>
        Effect.gen(function* () {
            yield* applyRecords([debtEvent('second'), incoming('first'), incoming('second')]);

            expect(yield* read(`SELECT t.title FROM debt_events d INNER JOIN transactions t ON t.id = d.transaction_id`)).toEqual([
                { title: 'second' }
            ]);
            expect(yield* read('SELECT * FROM sync_pending')).toEqual([]);
        })
    );

    it.effect.each([
        { name: 'amount', spoil: 'UPDATE transaction_entries SET amount = 6 WHERE id = NEW.id' },
        { name: 'base amount', spoil: 'UPDATE transaction_entries SET base_amount = 99 WHERE id = NEW.id' },
        { name: 'omitted entry kind', spoil: `UPDATE transaction_entries SET kind = 'DEBT_SETTLEMENT' WHERE id = NEW.id` },
        { name: 'omitted entry rate', spoil: 'UPDATE transaction_entries SET exchange_rate = 9 WHERE id = NEW.id' },
        { name: 'omitted entry date', spoil: 'UPDATE transaction_entries SET created_at = 1 WHERE id = NEW.id' },
        { name: 'title', spoil: `UPDATE transactions SET title = 'spoiled' WHERE id = NEW.transaction_id` },
        { name: 'omitted comment', spoil: `UPDATE transactions SET comment = 'spoiled' WHERE sync_id = 'second'` },
        { name: 'omitted date', spoil: `UPDATE transactions SET created_at = 1 WHERE id = NEW.transaction_id` },
        { name: 'zone', spoil: `UPDATE transaction_entries SET sync_zone = 'household' WHERE id = NEW.id` },
        { name: 'owner', spoil: `UPDATE transaction_entries SET transaction_id = ${here} WHERE id = NEW.id` },
        { name: 'missing entry', spoil: 'DELETE FROM transaction_entries WHERE id = NEW.id' },
        { name: 'missing transaction', spoil: `DELETE FROM transactions WHERE sync_id = 'second'` },
        {
            name: 'extra entry',
            spoil: `INSERT INTO transaction_entries (type, account_id, transaction_id, amount, sync_id) VALUES ('CREDIT', NEW.account_id, NEW.transaction_id, 1, 'extra')`
        },
        {
            name: 'extra receipt',
            spoil: `INSERT INTO transaction_receipts (transaction_id, fingerprint, scanned_at) SELECT id, 'receipt', 1 FROM transactions WHERE sync_id = 'second'`
        },
        {
            name: 'extra rejected group',
            spoil: `INSERT INTO transaction_rejected_groups (transaction_id, member_sync_ids, transfer_member_sync_ids) SELECT id, '["other"]', '[]' FROM transactions WHERE sync_id = 'second'`
        },
        { name: 'missing tag', table: 'transaction_tags', spoil: 'DELETE FROM transaction_tags WHERE sync_id = NEW.sync_id' },
        {
            name: 'omitted tag source',
            table: 'transaction_tags',
            spoil: `UPDATE transaction_tags SET source = 'RULE' WHERE sync_id = NEW.sync_id`
        },
        { name: 'skipped entry', timing: 'BEFORE', spoil: 'SELECT RAISE(IGNORE)' },
        { name: 'skipped tag', timing: 'BEFORE', table: 'transaction_tags', spoil: 'SELECT RAISE(IGNORE)' }
    ])(
        'applies a run one by one when a restored $name differs from its record, and uploads nothing',
        ({ spoil, table = 'transaction_entries', timing = 'AFTER' }) =>
            Effect.gen(function* () {
                const { rowsPerInsertOf, rollbackCount } = yield* applyRecords(
                    [incoming('first'), incoming('second')],
                    [
                        `CREATE TEMP TRIGGER spoil_entry ${timing} INSERT ON ${table}
                        WHEN NEW.sync_id LIKE 'first-%' AND (SELECT COUNT(*) FROM transactions) > 2 BEGIN ${spoil}; END`
                    ]
                );

                expect(rollbackCount).toBe(1);
                expect(rowsPerInsertOf('transactions')).toEqual([2]);
                expect(yield* read(RESTORED_ROWS)).toEqual([restoredRow('first'), restoredRow('second')]);
                expect(yield* read('SELECT * FROM transaction_receipts')).toEqual([]);
                expect(yield* read('SELECT * FROM transaction_rejected_groups')).toEqual([]);
                expect(yield* read('SELECT * FROM sync_outbox')).toEqual([]);
            })
    );

    it.effect.each([
        { name: 'with an entry', fields: {}, row: {} },
        { name: 'without entries and tags', fields: childless, row: childlessRow }
    ])('applies a run one by one when a transaction $name was not inserted', ({ fields, row }) =>
        Effect.gen(function* () {
            const { rollbackCount } = yield* applyRecords(
                [incoming('first'), incoming('second', fields)],
                [
                    `CREATE TEMP TRIGGER spoil_entry BEFORE INSERT ON transactions
                    WHEN NEW.sync_id = 'second' AND NOT EXISTS (SELECT 1 FROM transaction_entries) BEGIN SELECT RAISE(IGNORE); END`
                ]
            );

            expect(rollbackCount).toBe(1);
            expect(yield* read(RESTORED_ROWS)).toEqual([restoredRow('first'), { ...restoredRow('second'), ...row }]);
        })
    );

    it.effect.each([
        { name: 'keeps every row', prepared: [], rollbacks: 0 },
        {
            name: 'applies all of them one by one when the last one differs',
            prepared: [
                `CREATE TEMP TRIGGER spoil_entry AFTER INSERT ON transaction_entries
                WHEN NEW.sync_id = 'many-119-entry' AND NOT EXISTS (SELECT 1 FROM transaction_tags)
                BEGIN UPDATE transaction_entries SET sequence = 7 WHERE sync_id = 'many-0-entry'; END`
            ],
            rollbacks: 1
        }
    ])('$name across several inserts', ({ prepared, rollbacks }) =>
        Effect.gen(function* () {
            const names = Arr.makeBy(120, index => `many-${index}`);
            const { bulkCount, rollbackCount } = yield* applyRecords(
                names.map((name, index) => incoming(name, index % 7 === 0 ? { comment: '' } : {})),
                prepared
            );

            expect(bulkCount).toBe(120);
            expect(rollbackCount).toBe(rollbacks);
            expect(yield* read(RESTORED_ROWS)).toEqual(names.map(name => restoredRow(name)));
        })
    );

    it.effect('retries when an insert silently skips a sync record', () =>
        Effect.gen(function* () {
            const { rollbackCount } = yield* applyRecords(
                [incoming('first'), incoming('second')],
                [
                    `CREATE TEMP TRIGGER spoil_entry BEFORE INSERT ON sync_record
                WHEN NEW.sync_id = 'first' AND EXISTS (SELECT 1 FROM transactions WHERE sync_id = 'second')
                BEGIN SELECT RAISE(IGNORE); END`
                ]
            );

            expect(yield* read('SELECT sync_id FROM sync_record ORDER BY sync_id')).toEqual([{ sync_id: 'first' }, { sync_id: 'second' }]);
            expect(rollbackCount).toBe(1);
            expect(yield* read('SELECT * FROM sync_outbox')).toEqual([]);
        })
    );

    it.effect('restores household transactions together, and wakes a debt event that waited for one', () =>
        Effect.gen(function* () {
            const names = ['first', 'second', 'third'];
            const waiting = debtEvent('second');
            const { rowsPerInsertOf } = yield* applyRecords([
                { ...waiting, record: { ...waiting.record, zone: HOUSEHOLD_SYNC_ZONE } },
                ...names.map(name => incoming(name, {}, HOUSEHOLD_SYNC_ZONE))
            ]);

            expect(rowsPerInsertOf('transactions')).toEqual([3]);
            expect(yield* read(RESTORED_ROWS)).toEqual(names.map(name => restoredRow(name, HOUSEHOLD_SYNC_ZONE)));
            expect(yield* read(`SELECT t.title FROM debt_events d INNER JOIN transactions t ON t.id = d.transaction_id`)).toEqual([
                { title: 'second' }
            ]);
            expect(yield* read('SELECT * FROM sync_pending')).toEqual([]);
        })
    );
});
