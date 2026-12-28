import { makeTestDatabase } from '@budgie-at/test-kit';
import { HouseholdShareService, SyncUploadService } from '@budgie/cloud-sync';
import {
    Db,
    HOUSEHOLD_SYNC_ZONE,
    PERSONAL_SYNC_ZONE,
    SYNC_MOVED_FROM_MARKER_PREFIX,
    SYNC_MOVED_TO_MARKER_PREFIX,
    SyncZoneRoleEnum,
    TagSourceEnum,
    TransactionTagsRepository
} from '@budgie/contracts';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Exit from 'effect/Exit';
import * as Schema from 'effect/Schema';

import { onShareDevice, prepareDevice, queryRows, reconcileDevice, testDb } from '../../harness';

const IDS = (from: number, to: number) => `WITH RECURSIVE ids(id) AS (SELECT ${from} UNION ALL SELECT id + 1 FROM ids WHERE id < ${to})`;
const MOVED_IN = `["${SYNC_MOVED_FROM_MARKER_PREFIX}personal"]`;
const MOVED_OUT = `["${SYNC_MOVED_TO_MARKER_PREFIX}household"]`;

const run = (statements: readonly string[]) => Effect.forEach(statements, statement => testDb.$client.unsafe(statement), { discard: true });

const seedPayments = (count: number, extra: readonly string[] = []) =>
    Effect.andThen(
        prepareDevice(testDb, SyncZoneRoleEnum.OWNER),
        run([
            `INSERT INTO accounts (id, title, title_search, type, instrument_id, sync_id) VALUES (1, 'Joint', 'joint', 'CASH', 1, 'joint'), (2, 'Own', 'own', 'CASH', 1, 'own')`,
            `INSERT INTO categories (id, title, title_search, icon, sync_id) VALUES (9001, 'Food', 'food', 'Home', 'food'), (9002, 'Fun', 'fun', 'Home', 'fun')`,
            `INSERT INTO tags (id, title, title_search, sync_id) VALUES (1, 'Trip', 'trip', 'trip'), (2, 'Trip', 'trip', 'trip-again')`,
            `${IDS(1, count)} INSERT INTO transactions (id, type, title, operated_at, from_account_id, exchange_rate, external_source, sync_id)
                SELECT id, 'EXPENSE', 'payment', 1790000000, 1, 1, 'MANUAL', 'tx-' || id FROM ids`,
            `INSERT INTO transaction_entries (type, account_id, category_id, transaction_id, amount, exchange_rate, sync_id)
                SELECT 'CREDIT', 1, 9001, id, 5, 1, 'entry-' || id FROM transactions`,
            `INSERT INTO transaction_tags (transaction_id, tag_id, sync_id) SELECT id, 1, 'tag-of-' || id FROM transactions`,
            `INSERT INTO transaction_receipts (transaction_id, fingerprint, sync_id) SELECT id, 'print-' || id, 'receipt-' || id FROM transactions`,
            `INSERT INTO transaction_rejected_groups (transaction_id, member_sync_ids, transfer_member_sync_ids, sync_id)
                SELECT id, json_array(sync_id), '[]', 'group-' || id FROM transactions`,
            'DELETE FROM sync_outbox',
            ...extra
        ])
    );

const observe = <A, E>(move: Effect.Effect<A, E, Db | HouseholdShareService>) =>
    Effect.gen(function* () {
        const statements: string[] = [];
        const observed = yield* makeTestDatabase(testDb.$client, statement => statements.push(statement));
        const exit = yield* onShareDevice(observed, move).pipe(Effect.exit);

        return { exit, statements };
    });

const shareJoint = observe(Effect.flatMap(HouseholdShareService, service => service.shareAccount(1)));
const unshareJoint = observe(Effect.flatMap(HouseholdShareService, service => service.unshareAccounts([1])));

const outboxOf = (recordTypes: string) =>
    queryRows(
        testDb,
        `SELECT o.sync_zone || ' ' || COALESCE(c.title, g.title, o.sync_id) || ' ' || o.operation || ' ' || o.changed_columns AS row, o.sync_revision AS revision
        FROM sync_outbox o LEFT JOIN categories c ON c.sync_id = o.sync_id AND c.sync_zone = o.sync_zone
        LEFT JOIN tags g ON g.sync_id = o.sync_id AND g.sync_zone = o.sync_zone WHERE o.record_type IN (${recordTypes}) ORDER BY o.id`
    );

const zonesOf = (table: string) =>
    queryRows(testDb, `SELECT sync_zone AS zone, COUNT(*) AS total FROM ${table} GROUP BY sync_zone ORDER BY sync_zone`);

const UploadedTagsSchema = Schema.fromJsonString(Schema.Array(Schema.Struct({ syncId: Schema.String, isPrimary: Schema.Boolean })));

const uploadedPrimaryLinks = (zone: string) =>
    Effect.gen(function* () {
        const { saves } = yield* onShareDevice(
            testDb,
            Effect.flatMap(SyncUploadService, service => service.pending(200, new Set(), [PERSONAL_SYNC_ZONE, HOUSEHOLD_SYNC_ZONE], null))
        );
        const payment = saves.flatMap(({ records }) => records).find(record => record.recordName === 'tx-1' && record.zone === zone);
        const tags = yield* Schema.decodeUnknownEffect(UploadedTagsSchema)(payment?.encryptedFields['tags']);

        return tags.filter(({ isPrimary }) => isPrimary).map(({ syncId }) => syncId);
    });

const PRIMARY_LINKS = [
    { link: 'tag-of-1', primary: 'Trip' },
    { link: 'second-tag', primary: 'Trip' },
    { link: 'work-tag', primary: 'Work' },
    { link: 'none', primary: null }
];

describe('cloud-sync/share-bulk', () => {
    it.effect('moves a batch of payments with a fixed number of statements', () =>
        Effect.gen(function* () {
            yield* seedPayments(5);
            const few = yield* shareJoint;

            yield* seedPayments(100);
            const many = yield* shareJoint;

            expect(many.statements).toHaveLength(few.statements.length);
            expect(many.statements.length).toBeLessThan(60);

            for (const table of [
                'transactions',
                'transaction_entries',
                'transaction_tags',
                'transaction_receipts',
                'transaction_rejected_groups'
            ]) {
                expect(yield* zonesOf(table)).toEqual([{ zone: 'household', total: 100 }]);
            }

            expect(
                yield* queryRows(
                    testDb,
                    `SELECT DISTINCT c.title AS category, c.sync_zone AS categoryZone, g.title AS tag, g.sync_zone AS tagZone FROM transaction_entries e
                    INNER JOIN categories c ON c.id = e.category_id INNER JOIN transaction_tags tt ON tt.transaction_id = e.transaction_id INNER JOIN tags g ON g.id = tt.tag_id`
                )
            ).toEqual([{ category: 'Food', categoryZone: 'household', tag: 'Trip', tagZone: 'household' }]);
        })
    );

    it.effect('queues a new category or tag before the payment that needs it and after the earlier payments', () =>
        Effect.gen(function* () {
            yield* seedPayments(2, [
                `UPDATE transaction_entries SET category_id = 9002 WHERE transaction_id = 2`,
                'DELETE FROM sync_outbox',
                `INSERT INTO sync_outbox (record_type, sync_zone, sync_id, operation, changed_columns, sync_revision) VALUES ('Transaction', 'personal', 'tx-2', 'SAVE', '["title"]', 4)`
            ]);
            yield* shareJoint;

            expect(yield* outboxOf(`'Category', 'Tag', 'Transaction'`)).toEqual([
                { row: `personal tx-2 DELETE ${MOVED_OUT}`, revision: 5 },
                { row: 'household Food SAVE []', revision: 1 },
                { row: 'household Trip SAVE []', revision: 1 },
                { row: `household tx-1 SAVE ${MOVED_IN}`, revision: 1 },
                { row: `personal tx-1 DELETE ${MOVED_OUT}`, revision: 1 },
                { row: 'household Fun SAVE []', revision: 1 },
                { row: `household tx-2 SAVE ${MOVED_IN}`, revision: 1 }
            ]);
        })
    );

    it.effect('queues the payments merged into a moved one without changing the ones already waiting', () =>
        Effect.gen(function* () {
            yield* seedPayments(3, [
                `UPDATE transaction_entries SET original_transaction_id = transaction_id, transaction_id = 1 WHERE transaction_id > 1`,
                `UPDATE transactions SET consolidation_parent_transaction_id = 1 WHERE id > 1`,
                'DELETE FROM sync_outbox',
                `INSERT INTO sync_outbox (record_type, sync_zone, sync_id, operation, changed_columns, sync_revision) VALUES ('Transaction', 'personal', 'tx-3', 'DELETE', '[]', 4)`
            ]);
            yield* shareJoint;

            expect(yield* outboxOf(`'Transaction'`)).toEqual([
                { row: 'personal tx-3 DELETE []', revision: 4 },
                { row: `household tx-1 SAVE ${MOVED_IN}`, revision: 1 },
                { row: `personal tx-1 DELETE ${MOVED_OUT}`, revision: 1 },
                { row: 'personal tx-2 SAVE []', revision: 1 }
            ]);
        })
    );

    it.effect('keeps one tag when two tags of a payment have the same name', () =>
        Effect.gen(function* () {
            yield* seedPayments(2, [
                `INSERT INTO transaction_tags (transaction_id, tag_id, sync_id) VALUES (1, 2, 'second-tag')`,
                `UPDATE transaction_tags SET rowid = rowid + 100 WHERE sync_id = 'tag-of-1'`
            ]);
            yield* shareJoint;

            const keeping = (name: string) => [
                { name, title: 'Trip', zone: 'household' },
                { name: 'tag-of-2', title: 'Trip', zone: 'household' }
            ];

            expect([keeping('tag-of-1'), keeping('second-tag')]).toContainEqual(
                yield* queryRows(
                    testDb,
                    `SELECT tt.sync_id AS name, g.title, tt.sync_zone AS zone FROM transaction_tags tt INNER JOIN tags g ON g.id = tt.tag_id ORDER BY 1`
                )
            );
        })
    );

    it.effect('unshares a payment tagged after sharing with a second tag of the same name', () =>
        Effect.gen(function* () {
            yield* seedPayments(2, [
                `INSERT INTO tags (id, title, title_search, sync_id) VALUES (3, 'Holiday', 'holiday', 'holiday')`,
                `UPDATE transaction_tags SET tag_id = 3 WHERE transaction_id = 2`
            ]);
            yield* shareJoint;

            const [{ id }] = yield* queryRows<{ readonly id: number }>(
                testDb,
                `SELECT id FROM tags WHERE title = 'Holiday' AND sync_zone = 'household'`
            );

            yield* run([`UPDATE tags SET title = 'Trip', title_search = 'trip' WHERE id = ${id}`]);
            yield* Effect.flatMap(TransactionTagsRepository, repository =>
                repository.addTagByTransactionIds([1], id, TagSourceEnum.RULE)
            ).pipe(Effect.provide(TransactionTagsRepository.layer), Effect.provideService(Db, testDb));
            yield* run([`DELETE FROM sync_outbox WHERE record_type = 'Transaction'`]);

            const tagRows = queryRows(
                testDb,
                `SELECT tt.transaction_id AS payment, tt.source, g.title || ' ' || g.sync_zone AS tag, tt.sync_zone AS zone
                FROM transaction_tags tt INNER JOIN tags g ON g.id = tt.tag_id ORDER BY 1, 2 DESC`
            );

            expect(yield* tagRows).toEqual([
                { payment: 1, source: 'USER', tag: 'Trip household', zone: 'household' },
                { payment: 1, source: 'RULE', tag: 'Trip household', zone: 'personal' },
                { payment: 2, source: 'USER', tag: 'Trip household', zone: 'household' }
            ]);

            const { exit, statements } = yield* unshareJoint;

            yield* exit;
            expect(statements.filter(statement => statement.includes('OR REPLACE'))).toEqual([]);
            const keeping = (source: string) => [
                { payment: 1, source, tag: 'Trip personal', zone: 'personal' },
                { payment: 2, source: 'USER', tag: 'Trip personal', zone: 'personal' }
            ];

            expect([keeping('USER'), keeping('RULE')]).toContainEqual(yield* tagRows);
            expect(yield* outboxOf(`'Transaction'`)).toEqual([
                { row: `personal tx-1 SAVE ["${SYNC_MOVED_FROM_MARKER_PREFIX}household"]`, revision: 1 },
                { row: 'household tx-1 DELETE []', revision: 1 },
                { row: `personal tx-2 SAVE ["${SYNC_MOVED_FROM_MARKER_PREFIX}household"]`, revision: 1 },
                { row: 'household tx-2 DELETE []', revision: 1 }
            ]);
        })
    );

    it.effect.each([HOUSEHOLD_SYNC_ZONE, PERSONAL_SYNC_ZONE].flatMap(zone => PRIMARY_LINKS.map(primaryLink => ({ ...primaryLink, zone }))))(
        'keeps the primary tag of a payment whose tags merge while moving to $zone: $link',
        ({ link, primary, zone }) =>
            Effect.gen(function* () {
                const isSharing = zone === HOUSEHOLD_SYNC_ZONE;

                yield* seedPayments(1, [
                    `INSERT INTO tags (id, title, title_search, sync_id) VALUES (3, 'Holiday', 'holiday', 'holiday'), (4, 'Work', 'work', 'work')`,
                    `INSERT INTO transaction_tags (transaction_id, tag_id, sync_id) VALUES (1, 3, 'second-tag'), (1, 4, 'work-tag')`
                ]);

                if (!isSharing) {
                    yield* (yield* shareJoint).exit;
                }

                yield* run([
                    `UPDATE tags SET title = 'Trip', title_search = 'trip' WHERE title = 'Holiday' AND sync_zone <> '${zone}'`,
                    `UPDATE transaction_tags SET is_primary = 1 WHERE sync_id = '${link}'`,
                    `DELETE FROM sync_outbox WHERE record_type = 'Transaction'`
                ]);

                const { exit, statements } = yield* isSharing ? shareJoint : unshareJoint;

                yield* exit;
                expect(statements.filter(statement => statement.includes('OR REPLACE'))).toEqual([]);

                const links = yield* queryRows<{
                    readonly link: string;
                    readonly tag: string;
                    readonly zones: string;
                    readonly isPrimary: number;
                }>(
                    testDb,
                    `SELECT tt.sync_id AS link, g.title AS tag, g.sync_zone || ' ' || tt.sync_zone AS zones, tt.is_primary AS isPrimary
                    FROM transaction_tags tt INNER JOIN tags g ON g.id = tt.tag_id ORDER BY g.title`
                );

                expect(links.map(({ tag, zones, isPrimary }) => ({ tag, zones, isPrimary }))).toEqual([
                    { tag: 'Trip', zones: `${zone} ${zone}`, isPrimary: Number(primary === 'Trip') },
                    { tag: 'Work', zones: `${zone} ${zone}`, isPrimary: Number(primary === 'Work') }
                ]);
                expect(yield* uploadedPrimaryLinks(zone)).toEqual(links.filter(({ tag }) => tag === primary).map(row => row.link));
            })
    );

    it.effect('undoes only the interrupted batch and finishes the move later', () =>
        Effect.gen(function* () {
            yield* seedPayments(150, [
                `CREATE TRIGGER interrupt BEFORE UPDATE OF sync_zone ON transactions WHEN new.id = 120 BEGIN SELECT RAISE(ABORT, 'interrupted'); END`
            ]);

            expect(Exit.isFailure((yield* shareJoint).exit)).toBe(true);
            expect(yield* zonesOf('transactions')).toEqual([
                { zone: 'household', total: 100 },
                { zone: 'personal', total: 50 }
            ]);
            expect(yield* zonesOf('transaction_entries')).toEqual(yield* zonesOf('transactions'));
            expect(yield* zonesOf(`sync_outbox WHERE record_type = 'Transaction'`)).toEqual([
                { zone: 'household', total: 100 },
                { zone: 'personal', total: 100 }
            ]);

            yield* run(['DROP TRIGGER interrupt']);
            yield* reconcileDevice(testDb);

            for (const table of ['transactions', 'transaction_entries', 'transaction_tags']) {
                expect(yield* zonesOf(table)).toEqual([{ zone: 'household', total: 150 }]);
            }

            expect(yield* outboxOf(`'Transaction'`)).toHaveLength(300);
        })
    );
});
