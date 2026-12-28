import { makeTestDatabase } from '@budgie-at/test-kit';
import { SYNC_RECORD_SCHEMA_VERSION, SyncApplyService } from '@budgie/cloud-sync';
import { AccountDebtTypeEnum, AccountTypeEnum, BORROWING_CATEGORY_ID, HOUSEHOLD_SYNC_ZONE, TagSourceEnum } from '@budgie/contracts';
import { TransactionDebtSettlementService } from '@budgie/ledger';
import { describe, expect, it } from '@effect/vitest';
import * as Arr from 'effect/Array';
import * as Effect from 'effect/Effect';
import * as Exit from 'effect/Exit';
import * as Reactivity from 'effect/reactivity/Reactivity';
import * as Record from 'effect/Record';
import * as Schema from 'effect/Schema';
import * as Client from 'effect/sql/SqlClient';
import * as Statement from 'effect/sql/Statement';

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
    TestLayer,
    TestSeedService,
    testDb
} from '../../harness';
import { editsOf } from '../../harness/cloud/merge-edits';
import { deletionOf, editFirstEntry, editRecord, openRecord } from '../../harness/cloud/merge-records';

import type { SyncIncomingRecordInterface } from '@budgie/cloud-sync';
import type { DB } from '@budgie/contracts';

const CLASSIFICATION_READ = 'SELECT ids.value AS syncId FROM json_each(?) ids';
const COMPARED_TABLES = [
    ['transactions', '*'],
    ['transaction_entries', '*'],
    ['transaction_tags', '*'],
    ['transaction_receipts', '*'],
    ['transaction_rejected_groups', '*'],
    ['debt_events WHERE deleted_at IS NOT 1', '*'],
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

const observe = (database: DB, individual = false) =>
    Effect.gen(function* () {
        const statements: string[] = [];
        const mutated = new Set<string>();
        const observed = yield* makeTestDatabase(
            database.$client,
            statement => statements.push(statement),
            ({ type, tables }) => Effect.sync(() => void tables.forEach(table => mutated.add(`${type}:${table}`)))
        );

        return {
            statements,
            mutated,
            observed: individual ? (yield* failStatement(observed, CLASSIFICATION_READ, failQuery, null)).database : observed
        };
    });

const inHousehold = (incoming: SyncIncomingRecordInterface): SyncIncomingRecordInterface => ({
    ...incoming,
    record: { ...openRecord(incoming), zone: HOUSEHOLD_SYNC_ZONE }
});

const forgetPayloads = (database: DB) =>
    database.$client.unsafe('UPDATE sync_record SET system_fields = NULL, payload = NULL, updated_at = 0');

const failQuery = (client: DB['$client']) => client.unsafe('SELECT * FROM missing_table');

const loseTransaction = (client: DB['$client']) => client.unsafe('ROLLBACK').pipe(Effect.andThen(failQuery(client)));

const failStatement = (
    device: DB,
    prefix: string,
    fail: (client: DB['$client']) => Effect.Effect<unknown, unknown> = failQuery,
    occurrence: number | null = 1
) =>
    Effect.gen(function* () {
        let matches = 0;
        const failedReads: string[] = [];
        const recovery: string[] = [];
        const client = new Proxy(device.$client, {
            get: (target, property, receiver): unknown =>
                property === 'unsafe'
                    ? (statement: string, params?: ReadonlyArray<unknown>) => {
                          if (failedReads.length > 0) {
                              recovery.push(statement);
                          }

                          matches += statement.startsWith(prefix) ? 1 : 0;

                          if (!statement.startsWith(prefix) || (occurrence !== null && matches !== occurrence)) {
                              return target.unsafe(statement, params);
                          }

                          failedReads.push(statement);

                          return fail(target);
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
            bulkInserts: applied
                .flatMap(({ statements }) => statements)
                .filter(statement => statement.endsWith('RETURNING rowid AS localRowId, *')).length,
            bulkEdits: applied.flatMap(({ statements }) => statements).filter(statement => statement.includes(') edits WHERE')).length,
            state: yield* readState(device)
        };
    });

const uploadSettlement = Effect.gen(function* () {
    const cloud = new FakeCloudTransport();
    const seed = new TestSeedService(testDb);
    const settlements = yield* TransactionDebtSettlementService;
    const cash = yield* seed.account({ title: 'Wallet' });
    const debt = yield* seed.account({
        title: 'Loan',
        type: AccountTypeEnum.DEBT,
        debtType: AccountDebtTypeEnum.BORROW,
        targetBalance: 500_000
    });
    yield* testDb.$client.unsafe(
        `INSERT INTO debt_events (debt_account_id, direction, source, amount, operated_at) VALUES (?, 'OPEN', 'OPENING', 500000, 1)`,
        [debt.id]
    );
    const expense = { accountId: cash.id, operatedAt: OPERATED_AT };
    const payment = yield* seed.manualExpense({ ...expense, amount: 100_000, title: 'Payment' });
    yield* seed.manualExpense({ ...expense, amount: 10_000, title: 'Neighbor' });

    const upload = Effect.gen(function* () {
        yield* refreshAllBalances(testDb);
        yield* pushDevice(testDb, cloud);

        return cloud.pull('reader')[0];
    });

    yield* settlements.attach({ transactionId: payment.id, debtAccountId: debt.id });
    const attached = yield* upload;
    yield* testDb.$client.unsafe('UPDATE transaction_entries SET amount = 120000, base_amount = 120000 WHERE transaction_id = ?', [
        payment.id
    ]);
    yield* settlements.resyncTransactions([payment.id]);
    const edited = yield* upload;
    yield* settlements.detach(payment.id);

    return { attached, edited, detached: yield* upload };
}).pipe(Effect.provide(TestLayer));

const readSettlement = (device: DB) =>
    queryRows(
        device,
        `SELECT d.amount, d.base_amount AS baseAmount, d.direction, e.amount AS paid, e.category_source AS categorySource, c.id AS category
    FROM debt_events d JOIN accounts a ON a.id = d.debt_account_id
    JOIN transactions t ON t.id = d.transaction_id
    JOIN transaction_entries e ON e.id = d.transaction_entry_id AND e.transaction_id = t.id
    JOIN categories c ON c.id = e.category_id
    WHERE d.deleted_at IS NULL AND d.source = 'INCOME_ATTACHMENT' AND t.title = 'Payment' AND a.title = 'Loan'`
    );

const startRestore = Effect.gen(function* () {
    const history = yield* uploadHistory(3);
    const records = titled(history.transactions, 'Expense');
    const { state: expected } = yield* restore(history, [records]);
    const device = yield* startDevice(history.parents);

    return { records, expected, device, before: yield* readState(device) };
});

describe('cloud-sync/bulk restore', () => {
    it.layer(makeTestDbLayer(null), { excludeTestServices: true })('a new device', it => {
        it.effect.each(
            [
                {
                    field: 'amount',
                    spoil: 'UPDATE transaction_entries SET amount = 99 WHERE transaction_id = (SELECT id FROM transactions WHERE sync_id = NEW.sync_id)'
                },
                {
                    field: 'base amount',
                    spoil: 'UPDATE transaction_entries SET base_amount = 99 WHERE transaction_id = (SELECT id FROM transactions WHERE sync_id = NEW.sync_id)'
                },
                { field: 'system fields', spoil: "UPDATE sync_record SET system_fields = 'wrong' WHERE sync_id = NEW.sync_id" },
                { field: 'schema version', spoil: 'UPDATE sync_record SET schema_version = 37 WHERE sync_id = NEW.sync_id' },
                { field: 'record type', spoil: "UPDATE sync_record SET record_type = 'Account' WHERE sync_id = NEW.sync_id" },
                { field: 'payload', spoil: "UPDATE sync_record SET payload = '{}' WHERE sync_id = NEW.sync_id" }
            ].flatMap(fault => ['INSERT', 'UPDATE'].map(operation => ({ ...fault, operation })))
        )('rolls back a grouped $operation when saving metadata changes the $field', ({ operation, spoil }) =>
            Effect.gen(function* () {
                const history = yield* uploadHistory(3);
                const expenses = yield* Effect.forEach(titled(history.transactions, 'Expense'), record =>
                    editFirstEntry(record, { amount: 5, baseAmount: undefined })
                );
                const editing = operation === 'UPDATE';
                const original = editing ? expenses.map(inHousehold).reverse() : expenses;
                const parents = editing ? [...history.parents.map(inHousehold), ...original] : history.parents;
                const records = original.map((record, index) => editRecord(record, { title: `Received ${index}` }));
                const replay = (individual: boolean) =>
                    Effect.gen(function* () {
                        const device = yield* startDevice(parents);
                        const { observed, statements } = yield* observe(device, individual);
                        yield* device.$client.unsafe(`CREATE TEMP TRIGGER spoil_record AFTER ${operation} ON sync_record
                            WHEN EXISTS (SELECT 1 FROM transactions WHERE sync_id = NEW.sync_id AND title = 'Received 0')
                            AND EXISTS (SELECT 1 FROM transactions WHERE title = 'Received 2')
                            BEGIN ${spoil}; END`);
                        const result = yield* apply(observed, records);
                        yield* device.$client.unsafe('DROP TRIGGER spoil_record');

                        expect(yield* queryRows(device, 'SELECT amount, base_amount FROM transaction_entries ORDER BY id')).toEqual(
                            records.map(() => ({ amount: 5, base_amount: null }))
                        );
                        expect(yield* queryRows(device, 'SELECT SUM(amount) AS total FROM account_balances')).toEqual([{ total: -15 }]);
                        yield* expectNothingQueued(device);
                        expect(statements.filter(statement => statement === 'ROLLBACK TO sync_apply_unit')).toHaveLength(1);
                        expect(statements.filter(statement => statement.startsWith('insert into "sync_record"'))).toHaveLength(
                            individual ? 3 : 4
                        );
                        expect(result.touched['Transaction']).toHaveLength(3);

                        return { result, state: yield* readState(device) };
                    });

                const control = yield* replay(true);
                expect(yield* replay(false)).toEqual(control);
            })
        );

        it.effect.each([
            { operation: 'taken id read', prefix: CLASSIFICATION_READ },
            { operation: 'account read', prefix: 'SELECT rowid AS localId, sync_zone AS syncZone' },
            { operation: 'edited transaction read', prefix: 'SELECT t.rowid AS localRowId, t.* FROM json_each(?) ids' },
            {
                operation: 'edited entry read',
                prefix: 'SELECT rowid AS localRowId, * FROM "transaction_entries" WHERE "transaction_id" IN'
            },
            { operation: 'entry insert', prefix: 'INSERT INTO "transaction_entries"' },
            { operation: 'inserted row check', prefix: 'SELECT rowid AS localRowId, * FROM "transactions" WHERE "id" IN' },
            { operation: 'entry update', prefix: 'UPDATE "transaction_entries" SET' },
            { operation: 'hold and merge check', prefix: 'SELECT 1 AS blocked FROM' },
            { operation: 'edited row check', prefix: 'SELECT t.rowid AS localRowId, t.* FROM json_each(?) ids', occurrence: 2 },
            { operation: 'record save', prefix: 'insert into "sync_record"' },
            { operation: 'pending deletion', prefix: 'delete from "sync_pending"', occurrence: 2 }
        ])('applies mixed records individually if the bulk $operation fails', ({ prefix, occurrence }) =>
            Effect.gen(function* () {
                const history = yield* uploadHistory(3);
                const [first, known, last] = titled(history.transactions, 'Expense');
                const initial = { ...history, parents: [...history.parents, known] };
                const edited = yield* editFirstEntry(editRecord(known, { title: 'Edited' }), { categorySource: 'AI' });
                const records = [first, edited, last];
                const expected = yield* restore(initial, [records]);
                const device = yield* startDevice(initial.parents);
                const { failedReads, database } = yield* failStatement(device, prefix, failQuery, occurrence);
                const result = yield* apply(database, records);

                expect(failedReads).toHaveLength(1);
                expect(result.touched['Transaction']).toHaveLength(3);
                expect(result).toEqual(expected.results[0]);
                expect(yield* readState(device)).toEqual(expected.state);
                yield* expectNothingQueued(device);
            })
        );

        it.effect.each([
            { operation: 'classification read', prefix: CLASSIFICATION_READ },
            { operation: 'insert', prefix: 'INSERT INTO "transaction_entries"' },
            { operation: 'inserted row check', prefix: 'SELECT rowid AS localRowId, * FROM "transaction_tags" WHERE "transaction_id" IN' }
        ])('never retries outside the transaction when a bulk $operation loses its savepoint', ({ prefix }) =>
            Effect.gen(function* () {
                const { records, expected, device, before } = yield* startRestore;
                const { failedReads, recovery, database } = yield* failStatement(device, prefix, loseTransaction);
                const result = yield* Effect.exit(apply(database, records));

                expect(failedReads).toHaveLength(1);
                expect(Exit.isFailure(result)).toBe(true);
                expect(yield* readState(device)).toEqual(before);
                expect(recovery[0]).toBe('ROLLBACK TO sync_apply_unit');
                expect(recovery).not.toContain('SAVEPOINT sync_apply_unit');

                yield* apply(device, records);
                expect(yield* readState(device)).toEqual(expected);
            })
        );

        it.effect.each([
            { operation: 'edit', trigger: 'UPDATE ON transaction_entries', prefix: 'UPDATE "transaction_entries" SET' },
            { operation: 'metadata save', trigger: 'UPDATE ON sync_record', prefix: 'insert into "sync_record"' }
        ])('aborts a bulk $operation after SQLite rolls back without transaction introspection', ({ trigger, prefix }) =>
            Effect.gen(function* () {
                const history = yield* uploadHistory(3);
                const known = alreadySynced(history);
                const records = yield* recategorise(history, titled(history.transactions, 'Expense'));
                const expected = yield* restore(known, [records]);
                const device = yield* startDevice(known.parents);
                const before = yield* readState(device);
                const client = yield* Client.make({
                    acquirer: device.$client.reserve,
                    compiler: Statement.makeCompilerSqlite(),
                    driver: 'sqlite',
                    spanAttributes: []
                }).pipe(Effect.provide(Reactivity.layer));
                const { observed, statements } = yield* observe(yield* makeTestDatabase(client));

                yield* device.$client.unsafe(
                    `CREATE TEMP TRIGGER lose_transaction BEFORE ${trigger} BEGIN SELECT RAISE(ROLLBACK, 'lost'); END`
                );
                const result = yield* Effect.exit(apply(observed, records));
                yield* device.$client.unsafe('DROP TRIGGER lose_transaction');

                const failed = statements.findIndex(statement => statement.startsWith(prefix));
                expect(failed).toBeGreaterThan(0);
                expect(Exit.isFailure(result)).toBe(true);
                expect(statements[failed + 1]).toBe('ROLLBACK TO sync_apply_unit');
                expect(statements.slice(failed)).not.toContain('SAVEPOINT sync_apply_unit');
                expect(
                    statements
                        .slice(failed + 1)
                        .filter(statement => /^(insert|update|delete)/iu.test(statement) && !statement.includes('sync_apply_state'))
                ).toEqual([]);
                expect(yield* readState(device)).toEqual(before);
                yield* apply(observed, records);
                expect(yield* readState(device)).toEqual(expected.state);
                yield* expectNothingQueued(device);
            })
        );

        it.effect.each([
            { operation: 'insert', prefix: 'INSERT INTO "transaction_entries"' },
            { operation: 'final readback', prefix: 'SELECT rowid AS localRowId, * FROM "transaction_tags" WHERE "transaction_id" IN' }
        ])('leaves nothing behind when interrupted during bulk $operation and finishes on retry', ({ prefix }) =>
            Effect.gen(function* () {
                const { records, expected, device, before } = yield* startRestore;
                const { recovery, database } = yield* failStatement(device, prefix, () => Effect.interrupt);
                const result = yield* Effect.exit(apply(database, records));

                expect(Exit.hasInterrupts(result)).toBe(true);
                expect(recovery).not.toContain('SAVEPOINT sync_apply_unit');
                expect(yield* readState(device)).toEqual(before);

                yield* apply(device, records);
                expect(yield* readState(device)).toEqual(expected);
            })
        );

        it.effect('bounds classification and fallback when one record fails in the middle of a paused restore', () =>
            Effect.gen(function* () {
                const history = yield* uploadHistory(451);
                const records = titled(history.transactions, 'Expense').filter(
                    record => !('deletedAt' in openRecord(record).encryptedFields)
                );
                const broken = editRecord(records[250], { title: 'Broken' });
                const orphan = editRecord(records[421], { fromAccountSyncId: 'missing-account' });
                const paused = records
                    .with(250, broken)
                    .with(421, orphan)
                    .map(record => ({
                        ...record,
                        record: { ...openRecord(record), schemaVersion: SYNC_RECORD_SCHEMA_VERSION + 1 }
                    }));
                const resume = (individual: boolean) =>
                    Effect.gen(function* () {
                        const device = yield* startDevice(history.parents);
                        yield* apply(device, paused);
                        expect(yield* countRows(device, 'sync_pending')).toBe(paused.length);
                        yield* device.$client.unsafe(`UPDATE sync_pending SET payload = json_set(payload, '$.schemaVersion', ?)`, [
                            SYNC_RECORD_SCHEMA_VERSION
                        ]);
                        yield* device.$client.unsafe(
                            `CREATE TEMP TRIGGER break_insert BEFORE INSERT ON transactions WHEN NEW.title = 'Broken' BEGIN SELECT RAISE(ABORT, 'broken'); END`
                        );
                        const { statements, observed } = yield* observe(device, individual);
                        const result = yield* onDevice(
                            observed,
                            Effect.flatMap(SyncApplyService, service => service.resume())
                        );
                        yield* device.$client.unsafe('DROP TRIGGER break_insert');
                        yield* expectNothingQueued(device);

                        return {
                            result,
                            state: yield* readState(device),
                            statements,
                            classifications: statements.filter(statement => statement.startsWith(CLASSIFICATION_READ)).length
                        };
                    });
                const control = yield* resume(true);
                const bulk = yield* resume(false);

                expect(bulk.result.rejected.map(item => item.recordName)).toEqual([openRecord(broken).recordName]);
                expect(bulk.result.heldBack).toBe(1);
                expect(bulk.result.touched['Transaction']).toHaveLength(records.length - 2);
                expect(bulk.result).toEqual(control.result);
                expect(bulk.state).toEqual(control.state);
                expect(bulk.classifications).toBe(3);
                expect(bulk.statements.length).toBeLessThan(control.statements.length * 0.6);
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
            { name: 'one batch', size: 1000 },
            { name: 'several inserts per table', size: 1000, count: 120 },
            { name: 'small batches', size: 7 },
            { name: 'reversed small batches', size: 5, isReversed: true }
        ])('leaves the same rows as the record by record path: $name', ({ size, count = 24, isReversed = false }) =>
            Effect.gen(function* () {
                const history = yield* uploadHistory(count);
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

        it.effect.each([
            { name: 'a household', isShared: () => true, size: 1000 },
            { name: 'a household in reversed small batches', isShared: () => true, size: 5, isReversed: true },
            { name: 'both zones', isShared: (index: number) => index % 2 === 0, size: 1000 }
        ])('restores and edits $name like the record by record path', ({ isShared, size, isReversed = false }) =>
            Effect.gen(function* () {
                const uploaded = yield* uploadHistory(24);
                const history = {
                    parents: isShared(1) ? uploaded.parents.map(inHousehold) : uploaded.parents,
                    transactions: uploaded.transactions.map((record, index) => (isShared(index) ? inHousehold(record) : record))
                };
                const plain = titled(history.transactions, 'Expense');
                const edits = yield* recategorise(uploaded, plain);
                const ordered = [history.transactions, edits].map(records => (isReversed ? [...records].reverse() : records));
                const batches = ordered.flatMap(records => Arr.chunksOf(records, size));
                const oneByOne = yield* restore(history, batches, device =>
                    markAsKnown(device, history.transactions).pipe(
                        Effect.andThen(
                            device.$client.unsafe(`CREATE TEMP TRIGGER link_debt AFTER INSERT ON transaction_entries BEGIN
                                INSERT INTO debt_events (debt_account_id, transaction_id, direction, source, amount, operated_at, deleted_at)
                                VALUES (NEW.account_id, NEW.transaction_id, 'OPEN', 'MANUAL', 1, 1, 1); END`)
                        )
                    )
                );
                yield* oneByOne.device.$client.unsafe('DROP TRIGGER link_debt');
                const bulk = yield* restore(history, batches);

                expect(bulk.state).toEqual(oneByOne.state);
                expect(bulk.results).toEqual(oneByOne.results);
                expect(oneByOne.bulkInserts).toBe(0);
                expect(oneByOne.bulkEdits).toBe(0);
                expect(bulk.bulkInserts).toBeGreaterThan(0);
                expect(bulk.bulkEdits).toBeGreaterThan(0);
            })
        );

        it.effect.each([{ eventFirst: true }, { eventFirst: false }])(
            'restores, resyncs and detaches a loan payment with eventFirst=$eventFirst',
            ({ eventFirst }) =>
                Effect.gen(function* () {
                    const { attached, edited, detached } = yield* uploadSettlement;
                    const payments = attached.records.filter(isTransaction);
                    const events = attached.records.filter(record => openRecord(record).encryptedFields['source'] === 'INCOME_ATTACHMENT');
                    const parents = attached.records.filter(record => !payments.includes(record) && !events.includes(record));
                    const deliveries = eventFirst ? [events, payments] : [payments, events];
                    expect(events).toHaveLength(1);
                    const replay = (individual: boolean) =>
                        Effect.gen(function* () {
                            const device = yield* startDevice(parents);
                            const { observed, statements } = yield* observe(device, individual);
                            const snapshots = [];
                            const first = yield* apply(observed, deliveries[0]);
                            expect(first.heldBack).toBe(eventFirst ? 1 : 0);
                            const second = yield* apply(observed, deliveries[1]);
                            expect(second.heldBack).toBe(0);
                            expect(yield* readSettlement(device)).toHaveLength(1);
                            for (const batch of [attached, edited, detached]) {
                                const receive = onDevice(
                                    observed,
                                    Effect.flatMap(SyncApplyService, service => service.apply(batch, true))
                                );
                                const result = yield* receive;
                                yield* receive;
                                expect(result.rejected).toEqual([]);
                                expect(result.heldBack).toBe(0);
                                yield* expectNothingQueued(device);
                                snapshots.push({ result, state: yield* readState(device), payment: yield* readSettlement(device) });
                            }

                            expect(statements.some(statement => statement.endsWith('RETURNING rowid AS localRowId, *'))).toBe(!individual);
                            expect(yield* countRows(device, "debt_events WHERE source = 'INCOME_ATTACHMENT' AND deleted_at IS NULL")).toBe(
                                0
                            );

                            return snapshots;
                        });
                    const control = yield* replay(true);
                    const bulk = yield* replay(false);

                    expect(bulk).toEqual(control);
                    const expected = (amount: number) => [
                        {
                            amount,
                            paid: amount,
                            baseAmount: amount,
                            category: BORROWING_CATEGORY_ID,
                            categorySource: 'DEBT_SETTLEMENT',
                            direction: 'CLOSE'
                        }
                    ];
                    expect(bulk.map(({ payment }) => payment)).toEqual([expected(100_000), expected(120_000), []]);
                })
        );

        it.effect('keeps a queued household title while accepting categories and resolving a later conflict', () =>
            Effect.gen(function* () {
                const history = yield* uploadHistory(3);
                const expenses = titled(history.transactions, 'Expense').map(inHousehold);
                const edits = yield* recategorise(history, expenses);
                const middle = openRecord(expenses[1]).recordName;
                const replay = (individual: boolean) =>
                    Effect.gen(function* () {
                        const device = yield* startDevice([...history.parents.map(inHousehold), ...expenses]);
                        yield* device.$client.unsafe("UPDATE transactions SET title = 'Local' WHERE sync_id = ?", [middle]);
                        const { observed, statements } = yield* observe(device, individual);
                        const result = yield* apply(observed, edits.with(1, editRecord(edits[1], { title: 'Remote' })));
                        expect(
                            statements.filter(
                                statement => statement.includes(') edits WHERE') && statement.startsWith('UPDATE "transaction_entries"')
                            )
                        ).toHaveLength(individual ? 0 : 2);
                        const conflict = yield* onDevice(
                            observed,
                            Effect.flatMap(SyncApplyService, service =>
                                service.resolveConflict(editRecord(edits[1], { title: 'Conflict' }))
                            )
                        );
                        expect(
                            yield* countRows(device, "transactions WHERE title = 'Local' AND sync_id = ? AND sync_zone = ?", [
                                middle,
                                HOUSEHOLD_SYNC_ZONE
                            ])
                        ).toBe(1);
                        expect(
                            yield* countRows(
                                device,
                                `transaction_entries e JOIN categories c ON c.id = e.category_id WHERE e.category_source = 'AI' AND c.title = 'Groceries'`
                            )
                        ).toBe(3);
                        expect(yield* queryRows(device, 'SELECT sync_id, sync_zone FROM sync_outbox')).toEqual([
                            { sync_id: middle, sync_zone: HOUSEHOLD_SYNC_ZONE }
                        ]);
                        yield* assertStoredBalancesMatchLedger(device);

                        return { result, conflict, state: yield* readState(device) };
                    });

                expect(yield* replay(false)).toEqual(yield* replay(true));
            })
        );

        it.effect('applies new, edited and separately applied transactions in the order they came', () =>
            Effect.gen(function* () {
                const history = yield* uploadHistory(60);
                const plain = titled(history.transactions, 'Expense');
                const known = plain.filter((_, index) => index % 3 === 1);
                const edits = yield* recategorise(history, known);
                const batch = plain.map((record, index) =>
                    index % 3 === 1 ? edits[(index - 1) / 3] : editRecord(record, index % 3 === 2 ? { yieldKind: 'INTEREST' } : {})
                );
                const initial = { ...history, parents: [...history.parents, ...known] };
                const oneByOne = yield* restore(initial, [batch], device =>
                    markAsKnown(
                        device,
                        plain.filter((_, index) => index % 3 !== 1)
                    ).pipe(Effect.andThen(linkDeletedDebts(device)))
                );
                const bulk = yield* restore(initial, [batch]);

                expect(bulk.state).toEqual(oneByOne.state);
                expect(bulk.results).toEqual(oneByOne.results);
                expect(oneByOne.bulkInserts + oneByOne.bulkEdits).toBe(0);
                expect(bulk.bulkInserts).toBeGreaterThan(0);
                expect(bulk.bulkEdits).toBeGreaterThan(0);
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

        it.effect('rolls back earlier windows on a late failure and preserves a repeated key on retry', () =>
            Effect.gen(function* () {
                const history = yield* uploadHistory(240);
                const first = history.transactions.slice(0, 14);
                const remaining = history.transactions.slice(14);
                const [duplicate] = titled(remaining, 'Expense');
                const second = [...remaining, editRecord(duplicate, { title: 'Later edit' })];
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
                expect((yield* apply(device, first)).skipped).toBe(first.length);
                yield* apply(device, second);
                expect(yield* countRows(device, `transactions WHERE title = 'Later edit'`)).toBe(1);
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
                            `INSERT INTO debt_events (debt_account_id, transaction_id, direction, source, amount, operated_at, created_at, updated_at)
                            SELECT from_account_id, id, 'OPEN', 'MANUAL', 1, 1, 1, 1 FROM transactions WHERE sync_id = ?`,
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

        it.effect.each([
            { name: 'in order', isReversed: false },
            { name: 'in reversed order', isReversed: true }
        ])('converges with the record by record path after an older backup: $name', ({ isReversed }) =>
            Effect.gen(function* () {
                const history = yield* uploadHistory(30);
                const plain = history.transactions.filter(record => 'entries' in openRecord(record).encryptedFields);
                const older = plain.map(record => ({
                    ...record,
                    record: {
                        ...openRecord(record),
                        encryptedFields: Record.remove(openRecord(record).encryptedFields, 'comment')
                    }
                }));
                const edits = yield* recategorise(history, older);
                const deliveries = [...Arr.chunksOf(edits, 7), ...Arr.chunksOf(plain.slice(0, 5), 3)];
                const batches = isReversed ? deliveries.map(batch => [...batch].reverse()).reverse() : deliveries;
                const known = alreadySynced(history);
                const oneByOne = yield* restore(known, batches, device =>
                    forgetPayloads(device).pipe(Effect.andThen(linkDeletedDebts(device)))
                );
                const bulk = yield* restore(known, batches, forgetPayloads);

                expect(bulk.state).toEqual(oneByOne.state);
                expect(bulk.results).toEqual(oneByOne.results);
                expect(oneByOne.bulkEdits).toBe(0);
                expect(bulk.bulkEdits).toBeGreaterThan(0);

                const removed = edits.slice(0, 2).map(deletionOf);
                yield* onDevice(
                    bulk.device,
                    Effect.flatMap(SyncApplyService, service => service.apply({ records: [], deletions: removed }, true))
                );
                expect(yield* countRows(bulk.device, 'transactions')).toBe(history.transactions.length - removed.length);
                yield* assertStoredBalancesMatchLedger(bulk.device);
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
