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
                .filter(statement => statement.startsWith(`INSERT INTO "${table}"`) && statement.endsWith('AS syncId'))
                .map(statement => statement.split('), (').length);

        return { rowsPerInsertOf, bulkCount: Arr.reduce(rowsPerInsertOf('transactions'), 0, (total, count) => total + count) };
    }).pipe(Effect.provide(applyLayer));

const here = `(SELECT id FROM transactions WHERE sync_id = 'here')`;
const cash = `(SELECT id FROM accounts WHERE sync_id = 'cash')`;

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
            const { bulkCount } = yield* applyRecords([
                incoming('older'),
                incoming('newer', { comment: 'kept' }),
                incoming('coded', withEntry({ syncId: 'coded-entry', sequence: 3 }))
            ]);
            const rows = yield* read(
                `SELECT t.title, t.comment, e.sequence FROM transactions t INNER JOIN transaction_entries e ON e.transaction_id = t.id ORDER BY t.id`
            );

            expect(bulkCount).toBe(3);
            expect(rows).toEqual([
                { title: 'older', comment: '', sequence: 0 },
                { title: 'newer', comment: 'kept', sequence: 0 },
                { title: 'coded', comment: '', sequence: 3 }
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

    it.effect('applies a run one by one when a written entry differs from its record, and uploads nothing', () =>
        Effect.gen(function* () {
            const { rowsPerInsertOf } = yield* applyRecords(
                [incoming('first'), incoming('second')],
                [
                    `CREATE TEMP TRIGGER spoil_entry AFTER INSERT ON transaction_entries WHEN NEW.sync_id = 'first-entry' AND (SELECT COUNT(*) FROM transactions) > 2
                    BEGIN UPDATE transaction_entries SET amount = 6 WHERE id = NEW.id; END`
                ]
            );

            expect(rowsPerInsertOf('transactions')).toEqual([2]);
            expect(yield* read('SELECT amount FROM transaction_entries ORDER BY id')).toEqual([{ amount: 5 }, { amount: 5 }]);
            expect(yield* read('SELECT * FROM sync_outbox')).toEqual([]);
        })
    );
});
