import { makeTestDbLayer } from '@budgie-at/test-kit';
import { SYNC_RECORD_SCHEMA_VERSION } from '@budgie/cloud-sync';
import { PERSONAL_SYNC_ZONE, SyncRecordTypeEnum } from '@budgie/contracts';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Schema from 'effect/Schema';

import {
    captureMerged,
    incomeMergedOnTablet,
    mergedOnBoth,
    ORDERS,
    pair,
    PAIRED,
    permute,
    runCase,
    SEPARATE,
    separate,
    startWith
} from '../../harness/cloud/merge-devices';
import { AMOUNT, byExternalId, EDITED_AMOUNT } from '../../harness/cloud/merge-edits';
import { deletionOf, editFirstEntry, editRecord, openRecord } from '../../harness/cloud/merge-records';

import type { MergeCaseInterface } from '../../harness/cloud/merge-devices';
import type { SyncIncomingRecordInterface } from '@budgie/cloud-sync';

const WAITING = 10_000;
const BEYOND_ONE_TRANSACTION = 260;
const ABSORBED_ENTRIES = 'transaction_entries WHERE original_transaction_id IS NOT NULL';

const encodeJson = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown));

const claimed = Effect.gen(function* () {
    const devices = yield* pair;
    const { tablet } = devices;
    const [oldExpense, oldIncome] = yield* tablet.records('tx-expense', 'tx-income');

    yield* tablet.merge;
    yield* tablet.push;

    const [merge, expense, income] = yield* tablet.records('TRANSFER_PAIR', 'tx-expense', 'tx-income');

    return { ...devices, merge, expense, income, oldExpense, oldIncome };
});

const claimedForEmptyTablet = claimed.pipe(Effect.tap(({ tablet }) => tablet.startWithoutTransactions));

const settledPair = mergedOnBoth(pair).pipe(Effect.tap(({ settle }) => settle));

const category = (recordName: string, parentSyncId?: string) => ({
    systemFields: null,
    record: {
        recordType: SyncRecordTypeEnum.CATEGORY,
        recordName,
        zone: PERSONAL_SYNC_ZONE,
        schemaVersion: SYNC_RECORD_SCHEMA_VERSION,
        encryptedFields: { icon: 'Tag', title: recordName, ...(parentSyncId !== undefined && { parentSyncId }) }
    }
});

const children = (parent: string) =>
    Array.from({ length: BEYOND_ONE_TRANSACTION }, (_value, index) => category(`${parent}-${index}`, parent));

const expectEdited = ({ both, exchange }: Effect.Success<typeof pair>) =>
    Effect.gen(function* () {
        yield* exchange;
        yield* both(device => device.expectAmounts('tx-expense', [EDITED_AMOUNT]));
        yield* both(device => device.expectState({ merges: [] }));
        yield* both(device => device.matchesLedger);
    });

const undoOverEdit: MergeCaseInterface = {
    name: 'keeps an edit inside a merge when the undo arrives first',
    start: settledPair,
    steps: (devices, delivery) => {
        const { phone, tablet } = devices;

        return [
            tablet.editAmount('tx-expense'),
            phone.undo,
            phone.push,
            tablet.pull(delivery),
            tablet.expectAmounts('tx-expense', [EDITED_AMOUNT]),
            expectEdited(devices)
        ];
    }
};

const editOverUndo: MergeCaseInterface = {
    name: 'keeps the edit of a merge that arrives over an unsent undo',
    start: settledPair,
    steps: (devices, delivery) => {
        const { phone, tablet } = devices;

        return [
            tablet.editAmount('tx-expense'),
            tablet.push,
            phone.undo,
            phone.pull(delivery),
            phone.expectAmounts('tx-expense', [EDITED_AMOUNT]),
            expectEdited(devices)
        ];
    }
};

const undoneByOwnDevice = (order: readonly ['merge' | 'source', 'merge' | 'source']) =>
    Effect.gen(function* () {
        const devices = yield* settledPair;
        const { phone, tablet } = devices;
        const received = { merge: phone.receive(yield* phone.syncIdOf('TRANSFER_PAIR')), source: phone.receive('tx-expense', 'tx-income') };

        yield* tablet.undo;
        yield* tablet.editAmount('tx-expense');
        yield* tablet.push;
        yield* phone.undo;
        yield* received[order[0]];
        yield* received[order[1]];
        yield* phone.expectAmounts('tx-expense', [EDITED_AMOUNT]);
        yield* expectEdited(devices);
    });

const countLikeScans = <A, E, R>(client: Effect.Success<typeof pair>['phone']['database']['$client'], effect: Effect.Effect<A, E, R>) =>
    Effect.gen(function* () {
        const original = client.unsafe;
        let scans = 0;
        const counting: typeof original = <Row extends object>(statement: string, params?: ReadonlyArray<unknown>) => {
            scans += statement.includes(' LIKE ') ? 1 : 0;

            return original<Row>(statement, params);
        };

        Object.assign(client, { unsafe: counting });
        yield* effect.pipe(Effect.ensuring(Effect.sync(() => Object.assign(client, { unsafe: original }))));

        return scans;
    });

describe('cloud-sync/merges waiting for their sources', () => {
    it.layer(makeTestDbLayer(null), { excludeTestServices: true })('confirmation', it => {
        it.effect.each(permute([0, 1, 2]).flatMap(order => [false, true].map(isSingle => ({ order, isSingle }))))(
            'shows a source separately until every claimed source names the merge %o',
            ({ order, isSingle }) =>
                Effect.gen(function* () {
                    const { tablet, merge, income, expense, oldExpense } = yield* claimedForEmptyTablet;
                    const records = order.map(index => [merge, oldExpense, income][index]);

                    yield* isSingle ? Effect.forEach(records, record => tablet.deliver(record)) : tablet.deliver(...records);
                    yield* tablet.expectState({ ...SEPARATE, pending: 1 });
                    yield* tablet.deliver(expense);
                    yield* tablet.expectState({ ...PAIRED, pending: 0 });
                    yield* tablet.expectCount(ABSORBED_ENTRIES, 2);
                    yield* tablet.matchesLedger;
                })
        );

        it.effect('does not hide one source when the other was removed from the cloud', () =>
            Effect.gen(function* () {
                const { tablet, merge, income } = yield* claimedForEmptyTablet;

                yield* tablet.deliver(merge, income);
                yield* tablet.resume;
                yield* tablet.expectBalances([AMOUNT]);
                yield* tablet.matchesLedger;
            })
        );

        it.effect('does not trap a source behind a rejected group on the other', () =>
            Effect.gen(function* () {
                const { tablet, merge, expense } = yield* claimed;

                yield* tablet.undo;
                yield* tablet.push;

                const [undone] = yield* tablet.records('tx-income');

                expect(openRecord(undone).encryptedFields['rejectedGroups']).toBeDefined();
                yield* tablet.startWithoutTransactions;
                yield* tablet.deliver(merge, expense, undone);
                yield* tablet.expectState(SEPARATE);
            })
        );

        it.effect.each(['tx-income', 'tx-expense'])('keeps a merge whose waiting source got a comment: %s', side =>
            Effect.gen(function* () {
                const { phone, tablet, both, exchanged, merge, expense, income } = yield* claimed;
                const [seen, late] = side === 'tx-income' ? [income, expense] : [expense, income];

                yield* phone.comment(side);
                yield* phone.deliver(merge, seen);
                yield* phone.push;
                yield* tablet.pull();
                yield* phone.deliver(late);
                yield* phone.expectState(PAIRED);
                yield* exchanged(PAIRED);
                yield* both(device => device.expectCount(`transactions WHERE comment = 'lunch' AND deleted_at IS NULL`, 1));
            })
        );

        it.effect.each(['category', 'rejection'].flatMap(cause => ['tx-income', 'tx-expense'].map(side => ({ cause, side }))))(
            'keeps a merge that waits for a %o when its separated source gets a comment',
            ({ cause, side }) =>
                Effect.gen(function* () {
                    const { phone, tablet, merge, expense, income } = yield* claimed;

                    const [seen, late] = side === 'tx-income' ? [income, expense] : [expense, income];

                    yield* phone.deliver(merge, seen);

                    if (cause === 'category') {
                        yield* phone.deliver(yield* editFirstEntry(merge, { categorySyncId: 'late-category' }));
                    } else {
                        yield* phone.run(
                            `CREATE TEMP TRIGGER reject_merge BEFORE INSERT ON transactions WHEN NEW.consolidation_type IS NOT NULL
                            BEGIN SELECT RAISE(ABORT, 'rejected merge'); END`
                        );
                        yield* phone.deliver(late);
                        yield* phone.run('DROP TRIGGER reject_merge');
                        yield* phone.expectCount(`sync_pending WHERE missing_record_type = 'SchemaVersion'`, 1);
                    }

                    yield* phone.comment(side);
                    yield* phone.push;
                    yield* tablet.pull();
                    yield* tablet.expectState({ merges: ['TRANSFER_PAIR'], balances: [-AMOUNT, AMOUNT] });
                })
        );

        it.effect.each(['deleted soft', 'deleted hard', 'undone'] as const)(
            'ends a peer merge at once when a source it claims left here: %s',
            left =>
                Effect.gen(function* () {
                    const { phone, tablet } = yield* pair;

                    if (left === 'undone') {
                        yield* phone.merge;
                        yield* phone.undo;
                        yield* phone.run(`DELETE FROM sync_outbox WHERE operation = 'DELETE'`);
                    } else {
                        yield* phone.remove('tx-expense', left === 'deleted hard' ? 'hard' : 'soft');
                    }

                    yield* tablet.merge;
                    yield* tablet.push;

                    const delivered = left === 'undone' ? ['TRANSFER_PAIR'] : ['TRANSFER_PAIR', 'tx-income'];

                    yield* phone.deliver(...(yield* tablet.records(...delivered)));
                    yield* phone.expectState({ ...(left === 'undone' ? SEPARATE : separate([AMOUNT])), pending: 0 });
                    yield* phone.matchesLedger;
                })
        );

        it.effect.each(['never uploaded', 'uploaded before'])('takes the comment of a source whose merge was undone here: %s', history =>
            Effect.gen(function* () {
                const { phone, tablet, settle } = yield* pair;
                const isUploaded = history === 'uploaded before';

                yield* phone.merge;
                yield* isUploaded ? settle : Effect.void;
                yield* phone.undo;
                yield* isUploaded ? phone.run(`DELETE FROM sync_outbox WHERE operation = 'DELETE'`) : tablet.merge;
                yield* tablet.comment('tx-expense');
                yield* tablet.push;
                yield* phone.receive('tx-expense');
                yield* phone.expectState({ merges: [], pending: 0 });
                yield* phone.expectCount(`transactions WHERE comment = 'lunch'`, 1);
            })
        );

        it.effect('shows a source from an earlier batch once the category of its merge arrives', () =>
            Effect.gen(function* () {
                const { tablet, merge, income } = yield* claimedForEmptyTablet;

                yield* tablet.deliver(income);
                yield* tablet.deliver(yield* editFirstEntry(merge, { categorySyncId: 'late-category' }));
                yield* tablet.deliver(category('late-category'));
                yield* tablet.expectState({ ...separate([AMOUNT]), pending: 1 });
                yield* tablet.matchesLedger;
            })
        );

        it.effect('keeps an amount edited while its merge waits', () =>
            Effect.gen(function* () {
                const { phone, both, exchanged, merge, expense, income } = yield* claimed;

                yield* phone.deliver(merge, income);
                yield* phone.editAmount('tx-income');
                yield* phone.push;
                yield* phone.deliver(expense);
                yield* exchanged();
                yield* both(device => device.expectAmounts('tx-income', [EDITED_AMOUNT]));
            })
        );

        it.effect.each(ORDERS)('keeps a rejected duplicate apart when the other device merges it %o', delivery =>
            Effect.gen(function* () {
                const { phone, tablet, settled } = yield* startWith(device => [device.bank('bank-1'), device.capture(60)]);

                yield* phone.merge;
                yield* phone.undo;
                yield* phone.forgetUpload;
                yield* tablet.merge;
                yield* tablet.push;
                yield* phone.pull(delivery);
                yield* phone.expectState({ links: [] });
                yield* settled({ links: [] });
            })
        );

        it.effect('holds a merge whose source never arrives without moving money, until it is deleted', () =>
            Effect.gen(function* () {
                const { tablet, merge, oldExpense, oldIncome } = yield* claimedForEmptyTablet;

                yield* tablet.deliver(oldExpense, oldIncome);
                yield* tablet.deliver(merge);
                yield* tablet.expectState({ ...SEPARATE, pending: 1 });
                yield* tablet.apply({ records: [], deletions: [deletionOf(merge)] });
                yield* tablet.expectState({ ...SEPARATE, pending: 0 });
            })
        );

        it.effect('does not hold a bank row back for a capture that never arrives', () =>
            Effect.gen(function* () {
                const { tablet, cloud } = yield* captureMerged;

                yield* tablet.push;
                yield* tablet.reset;

                const [batch] = cloud.pull('device-x');
                const isCapture = (record: SyncIncomingRecordInterface) =>
                    openRecord(record).encryptedFields['consolidationParentTransactionSyncId'] !== undefined;

                yield* tablet.deliver(...batch.records.filter(record => !isCapture(record)));
                yield* tablet.expectCount(`transactions WHERE external_id = 'bank-0'`, 1);
                yield* tablet.expectBalances([-AMOUNT]);
                yield* tablet.deliver(...batch.records.filter(isCapture));
                yield* tablet.expectCount(ABSORBED_ENTRIES, 1);
                yield* tablet.expectBalances([-AMOUNT]);
                yield* tablet.matchesLedger;
            })
        );

        it.effect('scans no payloads for records that wait on an absent transaction', () =>
            Effect.gen(function* () {
                const { phone, tablet } = yield* startWith(() => []);
                const waitFor = (...externalIds: readonly string[]) =>
                    Effect.forEach(externalIds, externalId => tablet.bank(externalId)).pipe(
                        Effect.andThen(
                            tablet.run(
                                `UPDATE transactions SET consolidation_parent_transaction_id = ${byExternalId('parent')} WHERE external_id <> 'parent'`
                            )
                        ),
                        Effect.andThen(tablet.push)
                    );
                const scans = countLikeScans(phone.database.$client, phone.pullWithout('parent'));

                yield* tablet.bank('parent');
                yield* waitFor(...Array.from({ length: 12 }, (_value, index) => `waiting-${index}`));
                yield* phone.pullWithout('parent');
                expect(yield* phone.column('SELECT DISTINCT missing_record_type AS value FROM sync_pending')).toEqual(['transactions']);
                yield* tablet.seed.tag('unrelated');
                yield* tablet.push;
                expect(yield* scans).toBe(0);
                yield* waitFor('waiting-more');
                expect(yield* scans).toBe(0);
                yield* phone.expectCount('sync_pending', 13);
            })
        );

        it.effect('resolves a loop already stuck in sync_pending when sync resumes', () =>
            Effect.gen(function* () {
                const { phone, cloud } = yield* incomeMergedOnTablet;

                for (const { record, systemFields } of cloud.pull('device-a')[0].records) {
                    const { zone, recordName, recordType } = openRecord({ record, systemFields });

                    yield* phone.run(
                        `INSERT INTO sync_pending (sync_zone, sync_id, record_type, missing_record_type, missing_sync_id, system_fields, payload)
                        VALUES (?, ?, ?, 'transactions', ?, 'waiting', ?)`,
                        zone,
                        recordName,
                        recordType,
                        recordName,
                        yield* encodeJson(record)
                    );
                }

                yield* phone.resume;
                yield* phone.expectState({ ...PAIRED, pending: 0 });
            })
        );

        it.effect('keeps a source pending when the merge of its loop is rejected', () =>
            Effect.gen(function* () {
                const { phone, cloud, settled } = yield* incomeMergedOnTablet;

                yield* phone.run(
                    `CREATE TEMP TRIGGER reject_merge BEFORE INSERT ON transactions WHEN NEW.consolidation_type IS NOT NULL
                    BEGIN SELECT RAISE(ABORT, 'rejected merge'); END`
                );

                const { rejected } = yield* phone.apply(cloud.pull('device-a')[0]);

                yield* phone.run('DROP TRIGGER reject_merge');
                expect(rejected).toHaveLength(1);
                yield* phone.expectState(separate([-AMOUNT]));
                yield* phone.resume;
                yield* phone.expectState(PAIRED);
                yield* settled(PAIRED);
            })
        );

        it.effect('wakes more records than one transaction takes, also those that wait a second time', () =>
            Effect.gen(function* () {
                const { phone } = yield* startWith(() => []);

                yield* phone.deliver(...children('root'), ...children('middle'), category('middle', 'root'));
                yield* phone.deliver(category('root'));
                yield* phone.expectCount('sync_pending', 0);
                yield* phone.expectCount(`categories WHERE title LIKE 'root%' OR title LIKE 'middle%'`, 2 * BEYOND_ONE_TRANSACTION + 2);
            })
        );

        it.effect('shows every transaction that waited for a category merged away on the other device', () =>
            Effect.gen(function* () {
                const { phone, tablet } = yield* startWith(() => []);

                yield* phone.seed.category('Old');
                yield* phone.seed.category('New');
                yield* Effect.forEach(Array.from({ length: BEYOND_ONE_TRANSACTION }), (_value, index) => phone.bank(`tx-expense-${index}`));
                yield* phone.run(`UPDATE transaction_entries SET category_id = (SELECT id FROM categories WHERE title = 'Old')`);
                yield* phone.push;

                const [oldCategory] = yield* phone.column<string>(`SELECT sync_id AS value FROM categories WHERE title = 'Old'`);

                yield* tablet.pullWithout(oldCategory);
                yield* tablet.expectCount('sync_pending', BEYOND_ONE_TRANSACTION);
                yield* phone.mergeCategory('Old', 'New');
                yield* phone.push;
                yield* tablet.pull();
                yield* tablet.expectCount('sync_pending', 0);
                yield* tablet.expectCount(
                    `transaction_entries e INNER JOIN categories c ON c.id = e.category_id WHERE c.title = 'New'`,
                    BEYOND_ONE_TRANSACTION
                );
                yield* tablet.matchesLedger;
            })
        );

        it.effect('shows every transaction that names a category deleted here before the download', () =>
            Effect.gen(function* () {
                const { phone, tablet } = yield* startWith(() => []);

                yield* phone.seed.category('Old');
                yield* phone.push;
                yield* tablet.pull();
                yield* tablet.deleteCategory('Old');
                yield* tablet.push;
                yield* Effect.forEach(Array.from({ length: BEYOND_ONE_TRANSACTION }), (_value, index) => phone.bank(`tx-expense-${index}`));
                yield* phone.run(`UPDATE transaction_entries SET category_id = (SELECT id FROM categories WHERE title = 'Old')`);
                yield* phone.push;
                yield* tablet.pullUnfinished;
                const waitingAfterPages: number[] = [];

                yield* tablet.finishPull(
                    Effect.map(tablet.column<number>('SELECT COUNT(*) AS value FROM sync_pending'), counts => {
                        waitingAfterPages.push(...counts);
                    })
                );
                expect(waitingAfterPages).toEqual([10, 0]);
                yield* tablet.expectCount('transaction_entries WHERE category_id IS NULL', BEYOND_ONE_TRANSACTION);
                yield* tablet.matchesLedger;
            })
        );

        it.effect(
            'holds ten thousand waiting merges on resume',
            () =>
                Effect.gen(function* () {
                    const { tablet, merge } = yield* claimedForEmptyTablet;
                    const payload = (yield* encodeJson(
                        (yield* editFirstEntry(merge, { syncId: 'waiting-entry-INDEX', originalTransactionSyncId: 'missing-INDEX' })).record
                    )).replace(openRecord(merge).recordName, 'waiting-INDEX');

                    yield* tablet.run(
                        `WITH RECURSIVE numbers(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM numbers WHERE n < ${WAITING})
                        INSERT INTO sync_pending (sync_zone, sync_id, record_type, missing_record_type, missing_sync_id, system_fields, payload)
                        SELECT ?, 'waiting-' || n, ?, 'transactions', 'missing-' || n, 'waiting', replace(?, 'INDEX', n) FROM numbers`,
                        PERSONAL_SYNC_ZONE,
                        SyncRecordTypeEnum.TRANSACTION,
                        payload
                    );
                    expect((yield* tablet.resume).heldBack).toBe(WAITING);
                }),
            { timeout: 120_000 }
        );
    });

    it.layer(makeTestDbLayer(null), { excludeTestServices: true })('edits over an undo', it => {
        it.effect.each(ORDERS)(`${editOverUndo.name} %j`, delivery => runCase(editOverUndo, delivery));
        it.effect.each(ORDERS)(`${undoOverEdit.name} %j`, delivery => runCase(undoOverEdit, delivery));
    });

    it.layer(makeTestDbLayer(null), { excludeTestServices: true })('known limits', it => {
        it.effect('limit 4: the copy uploaded with a source beats the edit made inside its merge', () =>
            Effect.gen(function* () {
                const { phone, tablet, both, exchange, merge, expense } = yield* claimed;

                yield* phone.deliver(merge, expense);
                yield* phone.split('tx-expense', [10]);
                yield* phone.push;
                yield* tablet.pull();
                yield* tablet.editAmount('tx-expense');
                yield* tablet.push;
                yield* phone.receive('tx-income', openRecord(merge).recordName);
                yield* exchange;
                yield* both(device => device.expectAmounts('tx-expense', [AMOUNT]));
                yield* both(device => device.matchesLedger);
            })
        );

        it.effect.each([
            ['merge', 'source'],
            ['source', 'merge']
        ] as const)('takes the edit of the other device after an own undo without an edit, in any order: %s', order =>
            undoneByOwnDevice(order)
        );

        it.effect('keeps balances agreeing when a v6.208.4 device uploads a null parent for a source it separated itself', () =>
            Effect.gen(function* () {
                const { phone, cloud, exchanged, merge, expense, income, oldExpense } = yield* claimed;

                yield* phone.deliver(merge, expense, income);
                yield* phone.push;
                cloud.upload([editRecord(oldExpense, { comment: 'lunch' }).record]);
                yield* phone.pull();
                yield* exchanged(SEPARATE);
            })
        );

        it.effect('limit 9: undoing an in-place merge before its source arrived cannot reject that source', () =>
            Effect.gen(function* () {
                const { phone, tablet, both, exchange } = yield* startWith(device => [device.bank('bank-0'), device.bank('hand-0')]);

                yield* phone.absorb('bank-0', 'hand-0', 'MANUAL_EXPENSE_DUPLICATE');
                yield* phone.push;

                const source = yield* phone.records('hand-0');

                yield* tablet.receive('bank-0');
                yield* tablet.undo;
                yield* tablet.push;
                yield* tablet.deliver(...source);
                yield* exchange;
                yield* both(device => device.expectState({ balances: [-AMOUNT], links: ['hand-0 > bank-0'], outbox: [] }));
                yield* phone.expectState({ merges: ['MANUAL_EXPENSE_DUPLICATE'] });
                yield* tablet.expectState({ merges: [] });
                yield* both(device => device.matchesLedger);
            })
        );
    });
});
