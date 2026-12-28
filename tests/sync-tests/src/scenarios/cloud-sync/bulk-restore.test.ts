import { makeTestDatabase } from '@budgie-at/test-kit';
import { SyncApplyService } from '@budgie/cloud-sync';
import { TagSourceEnum } from '@budgie/contracts';
import { describe, expect, it } from '@effect/vitest';
import * as Arr from 'effect/Array';
import * as Effect from 'effect/Effect';
import * as Exit from 'effect/Exit';
import * as Record from 'effect/Record';
import * as Schema from 'effect/Schema';

import {
    assertStoredBalancesMatchLedger,
    countRows,
    Db,
    FakeCloudTransport,
    makeTestDbLayer,
    onDevice,
    OPERATED_AT,
    pushDevice,
    queryRows,
    refreshAllBalances,
    resetTestDb,
    TestSeedService,
    testDb
} from '../../harness';
import { editsOf } from '../../harness/cloud/merge-edits';
import { editFirstEntry, editRecord, openRecord } from '../../harness/cloud/merge-records';

import type { SyncIncomingRecordInterface } from '@budgie/cloud-sync';
import type { DB } from '@budgie/contracts';

const COMPARED_TABLES = [
    ['transactions', '*'],
    ['transaction_entries', '*'],
    ['transaction_tags', '*'],
    ['transaction_receipts', '*'],
    ['sync_record', 'sync_zone, sync_id, record_type, system_fields, payload, schema_version'],
    ['sync_pending', 'sync_zone, sync_id, missing_record_type, missing_sync_id, payload'],
    ['sync_outbox', 'sync_zone, sync_id, operation, changed_columns'],
    ['account_balances', 'account_id, amount'],
    ['sync_apply_state', '*']
] as const;

const tagsSchema = Schema.fromJsonString(Schema.Array(Schema.Record(Schema.String, Schema.Unknown)));

const isTransaction = (incoming: SyncIncomingRecordInterface) => openRecord(incoming).recordType === 'Transaction';

const apply = (database: DB, records: readonly SyncIncomingRecordInterface[]) =>
    onDevice(
        database,
        Effect.flatMap(SyncApplyService, service => service.apply({ records, deletions: [] }, true))
    );

const readState = (database: DB) =>
    Effect.forEach(COMPARED_TABLES, ([table, columns]) => queryRows(database, `SELECT ${columns} FROM ${table} ORDER BY 1, 2`));

const markAsKnown = (database: DB, transactions: readonly SyncIncomingRecordInterface[]) =>
    Effect.forEach(
        transactions.map(openRecord),
        ({ zone, recordName, recordType }) =>
            database.$client.unsafe('INSERT INTO sync_record (sync_zone, sync_id, record_type) VALUES (?, ?, ?)', [
                zone,
                recordName,
                recordType
            ]),
        { discard: true }
    );

const linkDeletedDebts = (database: DB) =>
    database.$client.unsafe(`INSERT INTO debt_events (debt_account_id, transaction_id, direction, source, amount, operated_at, deleted_at)
        SELECT DISTINCT account_id, transaction_id, 'OPEN', 'MANUAL', 1, 1, 1 FROM transaction_entries`);

const titled = (transactions: readonly SyncIncomingRecordInterface[], title: string) =>
    transactions.filter(record => String(openRecord(record).encryptedFields['title']).startsWith(title));

const expectNothingQueued = (device: DB) =>
    Effect.gen(function* () {
        expect(yield* countRows(device, 'sync_outbox')).toBe(0);
        expect(yield* countRows(device, 'transactions WHERE needs_embedding = 1')).toBe(0);
        yield* assertStoredBalancesMatchLedger(device);
    });

const alreadySynced = (history: Effect.Success<ReturnType<typeof uploadHistory>>) => ({
    ...history,
    parents: [...history.parents, ...history.transactions]
});

const observe = (database: DB) =>
    Effect.gen(function* () {
        const statements: string[] = [];
        const mutated = new Set<string>();
        const observed = yield* makeTestDatabase(
            database.$client,
            statement => statements.push(statement),
            ({ type, tables }) => Effect.sync(() => void tables.forEach(table => mutated.add(`${type}:${table}`)))
        );

        return { statements, mutated, observed };
    });

const failClassification = (device: DB, prefix: string, rollback = false) =>
    Effect.gen(function* () {
        const failedReads: string[] = [];
        const recovery: string[] = [];
        const client = new Proxy(device.$client, {
            get: (target, property, receiver): unknown =>
                property === 'unsafe'
                    ? (statement: string, params?: ReadonlyArray<unknown>) => {
                          if (failedReads.length > 0) {
                              recovery.push(statement);
                          }

                          if (!statement.startsWith(prefix)) {
                              return target.unsafe(statement, params);
                          }

                          failedReads.push(statement);
                          const failure = target.unsafe('SELECT * FROM missing_classification_table');

                          return rollback ? target.unsafe('ROLLBACK').pipe(Effect.andThen(failure)) : failure;
                      }
                    : Reflect.get(target, property, receiver)
        });

        return { failedReads, recovery, database: yield* makeTestDatabase(client) };
    });

const uploadHistory = (expenseCount: number) =>
    Effect.gen(function* () {
        const cloud = new FakeCloudTransport();
        const seed = new TestSeedService(testDb);
        const { bank, merge } = editsOf(testDb);
        const cash = yield* seed.account({ title: 'Cash' });
        const card = yield* seed.account({ title: 'Card' });
        const tag = yield* seed.tag('Trip');
        yield* seed.category('Groceries');

        yield* Effect.forEach(Arr.range(1, expenseCount), index =>
            Effect.gen(function* () {
                const { id } = yield* seed.manualExpense({
                    accountId: index % 3 === 0 ? card.id : cash.id,
                    amount: index * 10_000,
                    operatedAt: new Date(OPERATED_AT.getTime() + index * 1000),
                    title: `Expense ${index}`
                });

                yield* index % 2 === 0 ? seed.transactionTag(id, tag.id, TagSourceEnum.USER) : Effect.void;
            })
        );
        yield* seed.directTransfer({
            exchangeRate: 1,
            operatedAt: OPERATED_AT,
            sourceAccountId: cash.id,
            sourceAmount: 3_000_000,
            sourceEntryExchangeRate: 1,
            targetAccountId: card.id,
            targetAmount: 3_000_000,
            title: 'Move',
            toIban: null
        });
        yield* seed.accountPair();
        yield* bank('tx-expense', { mcc: '4829' });
        yield* bank('tx-income', { mcc: '4829', seconds: 5 });
        yield* merge;
        yield* testDb.$client.unsafe(`UPDATE transactions SET deleted_at = 1 WHERE title = 'Expense 4'`);
        yield* refreshAllBalances(testDb);
        yield* pushDevice(testDb, cloud);

        const records = cloud.pull('reader').flatMap(batch => batch.records);

        return {
            parents: records.filter(record => !isTransaction(record)),
            transactions: records.filter(isTransaction)
        };
    });

const recategorise = ({ parents }: Effect.Success<ReturnType<typeof uploadHistory>>, records: readonly SyncIncomingRecordInterface[]) => {
    const [category] = titled(parents, 'Groceries').map(openRecord);

    return Effect.forEach(records, (record, index) =>
        editFirstEntry(index % 3 === 0 ? editRecord(record, { title: `Edited ${index}`, comment: 'Weekly', updatedBy: 'user' }) : record, {
            categorySyncId: category.recordName,
            categorySource: 'AI',
            updatedAt: OPERATED_AT.getTime() + 60_000
        })
    );
};

const startDevice = (parents: readonly SyncIncomingRecordInterface[]) =>
    Effect.gen(function* () {
        const deviceB = yield* Db;

        yield* resetTestDb(deviceB);
        yield* apply(deviceB, parents);

        return deviceB;
    });

const restore = (
    { parents }: Effect.Success<ReturnType<typeof uploadHistory>>,
    batches: readonly (readonly SyncIncomingRecordInterface[])[],
    prepare: (database: DB) => Effect.Effect<unknown, unknown> = () => Effect.void
) =>
    Effect.gen(function* () {
        const device = yield* startDevice(parents);
        yield* prepare(device);

        const applied = yield* Effect.forEach(batches, records =>
            Effect.gen(function* () {
                const { statements, mutated, observed } = yield* observe(device);

                return { result: yield* apply(observed, records), statements, mutated };
            })
        );

        yield* assertStoredBalancesMatchLedger(device);

        return {
            device,
            results: applied.map(({ result }) => result),
            mutations: applied.map(({ mutated }) => mutated),
            bulkEdits: applied.flatMap(({ statements }) => statements).filter(statement => statement.includes(') edits WHERE')).length,
            state: yield* readState(device)
        };
    });

describe('cloud-sync/bulk restore', () => {
    it.layer(makeTestDbLayer(null), { excludeTestServices: true })('a new device', it => {
        it.effect.each([
            { operation: 'insert', prefix: 'SELECT ids.value AS syncId FROM json_each(?) ids' },
            { operation: 'edit', prefix: 'SELECT t.rowid AS localRowId, t.* FROM json_each(?) ids' }
        ])('applies mixed records individually if the bulk $operation classification read fails', ({ prefix }) =>
            Effect.gen(function* () {
                const history = yield* uploadHistory(3);
                const [first, known, last] = titled(history.transactions, 'Expense');
                const initial = { ...history, parents: [...history.parents, known] };
                const records = [first, editRecord(known, { title: 'Edited' }), last];
                const expected = yield* restore(initial, [records]);
                const device = yield* startDevice(initial.parents);
                const { failedReads, database } = yield* failClassification(device, prefix);
                const result = yield* apply(database, records);

                expect(failedReads).toHaveLength(1);
                expect(result.touched['Transaction']).toHaveLength(3);
                expect(result).toEqual(expected.results[0]);
                expect(yield* readState(device)).toEqual(expected.state);
                yield* expectNothingQueued(device);
            })
        );

        it.effect('never retries outside the transaction when a classification read loses its savepoint', () =>
            Effect.gen(function* () {
                const history = yield* uploadHistory(3);
                const device = yield* startDevice(history.parents);
                const before = yield* readState(device);
                const { failedReads, recovery, database } = yield* failClassification(
                    device,
                    'SELECT ids.value AS syncId FROM json_each(?) ids',
                    true
                );
                const result = yield* Effect.exit(apply(database, titled(history.transactions, 'Expense')));

                expect(failedReads).toHaveLength(1);
                expect(Exit.isFailure(result)).toBe(true);
                expect(yield* readState(device)).toEqual(before);
                expect(recovery[0]).toBe('ROLLBACK TO sync_apply_unit');
                expect(recovery).not.toContain('SAVEPOINT sync_apply_unit');
            })
        );

        it.effect('restores plain transactions with a bounded number of statements', () =>
            Effect.gen(function* () {
                const history = yield* uploadHistory(150);
                const device = yield* startDevice(history.parents);
                const plain = titled(history.transactions, 'Expense');
                const { statements, mutated, observed } = yield* observe(device);
                const { touched } = yield* apply(observed, plain);

                expect(touched['Transaction']).toHaveLength(150);
                expect(yield* countRows(device, 'transaction_tags')).toBe(75);
                expect(statements.length).toBeLessThan(120);
                expect([...mutated]).toEqual(
                    expect.arrayContaining([
                        'insert:transactions',
                        'insert:transaction_entries',
                        'insert:transaction_tags',
                        'insert:sync_record'
                    ])
                );
                yield* expectNothingQueued(device);
            })
        );

        it.effect.each([
            { name: 'one batch', size: 1000, isReversed: false },
            { name: 'small batches', size: 7, isReversed: false },
            { name: 'reversed small batches', size: 5, isReversed: true }
        ])('leaves the same rows as the record by record path: $name', ({ size, isReversed }) =>
            Effect.gen(function* () {
                const history = yield* uploadHistory(24);
                const ordered = isReversed ? [...history.transactions].reverse() : history.transactions;
                const duplicated = [...ordered.slice(0, 3), ...ordered.map(record => editRecord(record, {})), ...ordered.slice(5, 9)];
                const batches = Arr.chunksOf(duplicated, size);
                const oneByOne = yield* restore(history, batches, device => markAsKnown(device, history.transactions));
                const bulk = yield* restore(history, batches);

                expect(yield* countRows(bulk.device, 'transactions')).toBe(history.transactions.length);
                expect(bulk.state).toEqual(oneByOne.state);
                expect(bulk.results).toEqual(oneByOne.results);
            })
        );

        it.effect('applies the rest of a batch when one record breaks a constraint or misses its account', () =>
            Effect.gen(function* () {
                const history = yield* uploadHistory(12);
                const [broken, orphan, ...rest] = history.transactions.filter(record => 'tags' in openRecord(record).encryptedFields);
                const [tag] = yield* Schema.decodeEffect(tagsSchema)(String(openRecord(broken).encryptedFields['tags']));
                const tags = yield* Schema.encodeEffect(tagsSchema)([tag, { ...tag, syncId: 'same-tag-again' }]);
                const batch = [
                    rest[0],
                    editRecord(broken, { tags }),
                    rest[1],
                    editRecord(orphan, { fromAccountSyncId: 'missing-account' }),
                    ...rest.slice(2)
                ];
                const { device, results } = yield* restore(history, [batch]);

                expect(results[0].rejected.map(({ recordName }) => recordName)).toEqual([openRecord(broken).recordName]);
                expect(results[0].heldBack).toBe(1);
                expect(yield* countRows(device, 'transactions')).toBe(rest.length);
            })
        );

        it.effect('rolls the whole batch back when the app stops inside it and finishes on the next pass', () =>
            Effect.gen(function* () {
                const history = yield* uploadHistory(24);
                const [first, second] = Arr.chunksOf(history.transactions, 14);
                const expected = yield* restore(history, [first, second]);
                const device = yield* startDevice(history.parents);

                yield* apply(device, first);

                const before = yield* readState(device);

                yield* device.$client.unsafe(
                    `CREATE TEMP TRIGGER stop_apply BEFORE UPDATE ON account_balances BEGIN SELECT RAISE(ABORT, 'stopped'); END`
                );
                yield* Effect.flip(apply(device, second));
                expect(yield* readState(device)).toEqual(before);

                yield* device.$client.unsafe('DROP TRIGGER stop_apply');
                yield* apply(device, second);
                expect(yield* readState(device)).toEqual(expected.state);
                yield* assertStoredBalancesMatchLedger(device);
            })
        );
    });

    it.layer(makeTestDbLayer(null), { excludeTestServices: true })('edits of known transactions', it => {
        it.effect('applies new categories, titles and comments with a bounded number of statements', () =>
            Effect.gen(function* () {
                const history = yield* uploadHistory(150);
                const plain = titled(history.transactions, 'Expense').filter(
                    record => !('deletedAt' in openRecord(record).encryptedFields)
                );
                const device = yield* startDevice(alreadySynced(history).parents);
                const edits = yield* recategorise(history, plain);
                const { statements, mutated, observed } = yield* observe(device);
                const { touched, accountIds } = yield* apply(observed, edits);

                expect(touched['Transaction']).toHaveLength(plain.length);
                expect(accountIds).toHaveLength(2);
                expect(statements.length).toBeLessThan(80);
                expect([...mutated]).toEqual(expect.arrayContaining(['update:transactions', 'update:transaction_entries']));
                expect([...mutated].filter(mutation => mutation.endsWith(':transaction_tags'))).toEqual([]);
                expect(
                    yield* countRows(
                        device,
                        `transaction_entries e INNER JOIN categories c ON c.id = e.category_id WHERE c.title = 'Groceries' AND e.category_source = 'AI'`
                    )
                ).toBe(plain.length);
                expect(yield* countRows(device, `transactions WHERE comment = 'Weekly' AND title LIKE 'Edited %'`)).toBe(
                    Math.ceil(plain.length / 3)
                );
                yield* expectNothingQueued(device);
            })
        );

        it.effect.each([
            { name: 'one batch', size: 1000 },
            { name: 'small batches', size: 7 }
        ])('leaves the same rows as the record by record path: $name', ({ size }) =>
            Effect.gen(function* () {
                const history = yield* uploadHistory(30);
                const known = alreadySynced(history);
                const edited = yield* recategorise(
                    history,
                    history.transactions.filter(record => 'entries' in openRecord(record).encryptedFields)
                );
                const [amount, category, account, , locallyEdited, , marked, received, rejected] = titled(history.transactions, 'Expense');
                const [owing, held, holder, copied, source] = titled(history.transactions, 'Expense').slice(19);
                const copyOfSource = yield* editFirstEntry(source, { amount: 1, originalTransactionSyncId: openRecord(source).recordName });
                const markedRecord = openRecord(marked);
                const editsLocally = (device: DB) =>
                    Effect.gen(function* () {
                        yield* device.$client.unsafe('UPDATE transactions SET refund_auto_pair_disabled = 1 WHERE sync_id = ?', [
                            markedRecord.recordName
                        ]);
                        yield* device.$client.unsafe(
                            `INSERT INTO transaction_receipts (transaction_id, fingerprint, scanned_at) SELECT id, 'receipt', 1 FROM transactions WHERE sync_id = ?`,
                            [openRecord(received).recordName]
                        );
                        yield* device.$client.unsafe(
                            `INSERT INTO transaction_rejected_groups (transaction_id, member_sync_ids, transfer_member_sync_ids)
                            SELECT id, '["other"]', '[]' FROM transactions WHERE sync_id = ?`,
                            [openRecord(rejected).recordName]
                        );
                        yield* device.$client.unsafe(
                            `INSERT INTO debt_events (debt_account_id, transaction_id, direction, source, amount, operated_at)
                            SELECT from_account_id, id, 'OPEN', 'MANUAL', 1, 1 FROM transactions WHERE sync_id = ?`,
                            [openRecord(owing).recordName]
                        );
                        yield* device.$client.unsafe(
                            `UPDATE transaction_entries SET original_transaction_id = (SELECT id FROM transactions WHERE sync_id = ?)
                            WHERE transaction_id = (SELECT id FROM transactions WHERE sync_id = ?)`,
                            [openRecord(held).recordName, openRecord(holder).recordName]
                        );
                        yield* device.$client.unsafe(
                            `UPDATE sync_record SET payload = json_set(payload, '$.encryptedFields.entries', ?) WHERE sync_id = ?`,
                            [String(openRecord(copyOfSource).encryptedFields['entries']), openRecord(copied).recordName]
                        );
                        yield* device.$client.unsafe('DELETE FROM sync_outbox');
                        yield* device.$client.unsafe(`UPDATE transactions SET title = 'Here' WHERE sync_id = ?`, [
                            openRecord(locallyEdited).recordName
                        ]);
                    });
                const keptApart = new Set([marked, copied, source].map(record => openRecord(record).recordName));
                const chunks = Arr.chunksOf(
                    [
                        ...edited.filter(record => !keptApart.has(openRecord(record).recordName)),
                        {
                            systemFields: 'unmarked',
                            record: {
                                ...markedRecord,
                                encryptedFields: Record.remove(markedRecord.encryptedFields, 'refundAutoPairDisabled')
                            }
                        },
                        yield* editFirstEntry(amount, { amount: 70_000 }),
                        yield* editFirstEntry(category, { categorySyncId: 'missing-category' }),
                        yield* editFirstEntry(account, { accountSyncId: 'missing-account' }),
                        ...edited.slice(4, 8).map(record => editRecord(record, { futureField: 'kept' })),
                        ...edited.slice(8, 11).map(record => editRecord(record, { tags: '[]' })),
                        editRecord(edited[11], { deletedAt: OPERATED_AT.getTime() }),
                        ...history.transactions.slice(12, 18),
                        ...edited.slice(14, 16)
                    ],
                    size
                );
                const batches = [
                    ...chunks,
                    [editRecord(owing, { comment: 'Owed' })],
                    [editRecord(held, { comment: 'Held' })],
                    [source, copied].map(record => editRecord(record, { comment: 'Copied' }))
                ];
                const oneByOne = yield* restore(known, batches, device =>
                    editsLocally(device).pipe(Effect.andThen(linkDeletedDebts(device)))
                );
                const bulk = yield* restore(known, batches, editsLocally);

                expect(yield* countRows(bulk.device, `transaction_entries WHERE category_source = 'AI'`)).toBeGreaterThan(10);
                expect(bulk.state).toEqual(oneByOne.state);
                expect(bulk.results).toEqual(oneByOne.results);
                expect(bulk.mutations).toEqual(oneByOne.mutations);
                expect(oneByOne.bulkEdits).toBe(0);
                expect(bulk.bulkEdits).toBeGreaterThan(0);
                expect(yield* countRows(bulk.device, `sync_outbox WHERE sync_id = '${markedRecord.recordName}'`)).toBe(1);
            })
        );

        it.effect('applies the rest of a batch when one edit breaks a constraint', () =>
            Effect.gen(function* () {
                const history = yield* uploadHistory(12);
                const edits = yield* recategorise(history, titled(history.transactions, 'Expense'));
                const broken = editRecord(edits[5], { title: 'Broken' });
                const { device, results } = yield* restore(alreadySynced(history), [edits.with(5, broken)], database =>
                    database.$client.unsafe(
                        `CREATE TEMP TRIGGER break_edit BEFORE UPDATE ON transactions WHEN NEW.title = 'Broken' BEGIN SELECT RAISE(ABORT, 'broken'); END`
                    )
                );
                yield* device.$client.unsafe('DROP TRIGGER break_edit');

                expect(results[0].rejected.map(({ recordName }) => recordName)).toEqual([openRecord(broken).recordName]);
                expect(results[0].touched['Transaction']).toHaveLength(edits.length - 1);
            })
        );

        it.effect('rolls the whole batch back when the app stops inside it and finishes on the next pass', () =>
            Effect.gen(function* () {
                const history = yield* uploadHistory(12);
                const known = alreadySynced(history);
                const edits = yield* recategorise(history, titled(history.transactions, 'Expense'));
                const expected = yield* restore(known, [edits]);
                const device = yield* startDevice(known.parents);
                const before = yield* readState(device);

                yield* device.$client.unsafe(
                    `CREATE TEMP TRIGGER stop_apply BEFORE UPDATE ON sync_record BEGIN SELECT RAISE(ABORT, 'stopped'); END`
                );
                yield* Effect.flip(apply(device, edits));
                yield* device.$client.unsafe('DROP TRIGGER stop_apply');
                expect(yield* readState(device)).toEqual(before);

                yield* apply(device, edits);
                expect(yield* readState(device)).toEqual(expected.state);
            })
        );
    });
});
