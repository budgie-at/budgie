import { makeTestDatabase } from '@budgie-at/test-kit';
import { SyncApplyService } from '@budgie/cloud-sync';
import { TagSourceEnum } from '@budgie/contracts';
import { describe, expect, it } from '@effect/vitest';
import * as Arr from 'effect/Array';
import * as Effect from 'effect/Effect';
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
import { editRecord, openRecord } from '../../harness/cloud/merge-records';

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

const uploadHistory = (expenseCount: number) =>
    Effect.gen(function* () {
        const cloud = new FakeCloudTransport();
        const seed = new TestSeedService(testDb);
        const { bank, merge } = editsOf(testDb);
        const cash = yield* seed.account({ title: 'Cash' });
        const card = yield* seed.account({ title: 'Card' });
        const tag = yield* seed.tag('Trip');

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

        const results = yield* Effect.forEach(batches, records => apply(device, records));

        yield* assertStoredBalancesMatchLedger(device);

        return { device, results, state: yield* readState(device) };
    });

describe('cloud-sync/bulk restore', () => {
    it.layer(makeTestDbLayer(null), { excludeTestServices: true })('a new device', it => {
        it.effect('restores plain transactions with a bounded number of statements', () =>
            Effect.gen(function* () {
                const history = yield* uploadHistory(150);
                const device = yield* startDevice(history.parents);
                const plain = history.transactions.filter(record =>
                    String(openRecord(record).encryptedFields['title']).startsWith('Expense')
                );
                const statements: string[] = [];
                const mutated = new Set<string>();
                const observed = yield* makeTestDatabase(
                    device.$client,
                    statement => statements.push(statement),
                    ({ tables }) => Effect.sync(() => void tables.forEach(table => mutated.add(table)))
                );
                const { touched } = yield* apply(observed, plain);

                expect(touched['Transaction']).toHaveLength(150);
                expect(yield* countRows(device, 'transaction_tags')).toBe(75);
                expect(statements.length).toBeLessThan(120);
                expect([...mutated]).toEqual(
                    expect.arrayContaining(['transactions', 'transaction_entries', 'transaction_tags', 'sync_record', 'account_balances'])
                );
                expect(yield* countRows(device, 'sync_outbox')).toBe(0);
                expect(yield* countRows(device, 'transactions WHERE needs_embedding = 1')).toBe(0);
                yield* assertStoredBalancesMatchLedger(device);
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
});
