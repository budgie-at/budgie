import { PORTABLE_COPY_STATEMENTS } from '@app/@generic/drizzle/constant/portable-copy-statements.constant';
import { TestSeedService, assertStoredBalancesMatchLedger, buildTestDb, makeTestDbLayer, resetTestDb } from '@budgie-at/test-kit';
import {
    CloudSyncLineageChoiceEnum,
    CloudSyncRestorePhaseEnum,
    HouseholdShareService,
    ICloudErrorCode,
    ICloudParticipantRole,
    ICloudSyncScope,
    ICloudZoneChangeReason,
    syncAccountBalanceRefresherLayer,
    SyncApplyService,
    SyncRestoreReconciliationService
} from '@budgie/cloud-sync';
import {
    Db,
    HOUSEHOLD_SYNC_ZONE,
    PERSONAL_SYNC_ZONE,
    SyncIdentityRepository,
    SyncResetRepository,
    SyncZoneRoleEnum
} from '@budgie/contracts';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import {
    FakeCloudTransport,
    testDb,
    deviceLayer,
    expectTitleZones,
    fetchedEvent,
    firstAccountIdOf,
    makeSyncServiceContext,
    metaWith,
    syncService,
    onDevice,
    onShareDevice,
    participantsFor,
    prepareDevice,
    pullDevice,
    pushDevice,
    readOutboxRows,
    reconcileDevice,
    refreshAllBalances,
    seedPersonalLedger,
    shareAccount,
    shareAndUpload,
    startHousehold,
    uploadDevice,
    OPERATED_AT
} from '../../harness';
import { editsOf } from '../../harness/cloud/merge-edits';
import { openRecord } from '../../harness/cloud/merge-records';
import { pullAll } from '../../harness/cloud/share-harness';
import { seedFamilyBudget } from '../../harness/seed/seed-family-budget';

import type { ShareCloudsInterface } from '../../harness/cloud/share-harness';
import type { DB, DbError } from '@budgie/contracts';

const reconciliationLayer = Layer.mergeAll(
    deviceLayer,
    SyncResetRepository.layer,
    SyncRestoreReconciliationService.layer.pipe(Layer.provide(SyncApplyService.layer.pipe(Layer.provide(syncAccountBalanceRefresherLayer))))
);

const onRestoredDevice = <A, E>(
    database: DB,
    effect: Effect.Effect<A, E, Db | SyncApplyService | SyncRestoreReconciliationService | SyncResetRepository>
) => effect.pipe(Effect.provide(reconciliationLayer), Effect.provideService(Db, database));

const readTitles = (database: DB) =>
    database.$client
        .unsafe<{ readonly title: string }>(`SELECT title FROM transactions WHERE deleted_at IS NULL ORDER BY title`)
        .pipe(Effect.map(rows => rows.map(({ title }) => title)));

const readOutbox = (database: DB) =>
    readOutboxRows(database).pipe(Effect.map(rows => rows.filter(({ recordType }) => recordType !== 'Category')));

const readSyncId = (database: DB, title: string) =>
    database.$client
        .unsafe<{ readonly syncId: string }>(`SELECT sync_id AS syncId FROM transactions WHERE title = ?`, [title])
        .pipe(Effect.map(([row]) => row.syncId));

const fullFetch = (database: DB, cloud: FakeCloudTransport, deviceId: string) =>
    onDevice(
        database,
        Effect.gen(function* () {
            const applyService = yield* SyncApplyService;

            for (const batch of cloud.pull(deviceId)) {
                yield* applyService.apply({ records: batch.records, deletions: [] });
            }
        })
    );

const reconcile = (restored: DB, inventory: ReadonlySet<string>, fetch: Effect.Effect<void, DbError>) =>
    onRestoredDevice(
        restored,
        Effect.gen(function* () {
            const reconciliation = yield* SyncRestoreReconciliationService;

            yield* reconciliation.prepare(true);
            yield* fetch;

            return yield* reconciliation.complete(PERSONAL_SYNC_ZONE, inventory);
        })
    );

const restoreAndReconcile = (restored: DB, cloud: FakeCloudTransport) =>
    reconcile(restored, cloud.inventory(PERSONAL_SYNC_ZONE), fullFetch(restored, cloud, 'device-restored'));

const reconcileWithoutFetch = (restored: DB, inventory: ReadonlySet<string>) => reconcile(restored, inventory, Effect.void);

const acquireRestoredDevice = Effect.promise(() => buildTestDb(null));

const seedCash = Effect.gen(function* () {
    const seed = new TestSeedService(testDb);
    const account = yield* seed.account({ title: 'Cash' });

    yield* seed.manualExpense({ accountId: account.id, amount: 5_000_000, operatedAt: OPERATED_AT, title: 'Cafe' });
    yield* seed.manualExpense({ accountId: account.id, amount: 7_000_000, operatedAt: OPERATED_AT, title: 'Lunch' });
    yield* refreshAllBalances(testDb);

    return { account, seed };
});

const expectCash = (database: DB, zone: string, includeTea: boolean) =>
    Effect.gen(function* () {
        yield* expectTitleZones(database, 'accounts', [['Cash', zone]]);
        expect(yield* readTitles(database)).toEqual(includeTea ? ['Cafe', 'Lunch', 'Tea'] : ['Cafe', 'Lunch']);
        expect(
            yield* database.$client.unsafe(
                `SELECT t.title, e.amount FROM transactions t JOIN transaction_entries e ON e.transaction_id = t.id
                JOIN accounts a ON a.id = e.account_id AND a.id = t.from_account_id
                WHERE t.sync_zone = a.sync_zone AND e.sync_zone = a.sync_zone AND e.deleted_at IS NULL ORDER BY t.title`
            )
        ).toEqual([
            { title: 'Cafe', amount: 5_000_000 },
            { title: 'Lunch', amount: 7_000_000 },
            ...(includeTea ? [{ title: 'Tea', amount: 2_000_000 }] : [])
        ]);
        yield* assertStoredBalancesMatchLedger(database);
    });

const seedOwnerCash = Effect.gen(function* () {
    const { clouds } = yield* startHousehold(SyncZoneRoleEnum.OWNER);
    const phone = editsOf(testDb);
    const account = yield* phone.seed.account({ title: 'Cash' });

    return { clouds, phone, account };
});

const setupBackup = Effect.gen(function* () {
    const preRestore = yield* Db;
    const restored = yield* acquireRestoredDevice;
    const cloud = new FakeCloudTransport();

    yield* resetTestDb(preRestore);
    yield* resetTestDb(restored);

    const { account, seed } = yield* seedCash;

    yield* pushDevice(testDb, cloud);
    yield* pullDevice(preRestore, cloud, 'device-b');
    yield* pullDevice(restored, cloud, 'device-backup');

    return { preRestore, restored, cloud, seed, account };
});

const makePortableCopy = Effect.gen(function* () {
    for (const statement of PORTABLE_COPY_STATEMENTS) {
        if (statement.startsWith('DELETE') || statement.startsWith('UPDATE')) {
            yield* testDb.$client.unsafe(statement.replaceAll('migrated.', ''));
        }
    }
});

const backupOfflineShare = Effect.fnUntraced(function* (
    includeOfflineExpense: boolean,
    hasPersonalRecords: boolean = true,
    role: SyncZoneRoleEnum = SyncZoneRoleEnum.OWNER
) {
    const { deviceB, clouds } = yield* startHousehold(role);

    if (role === SyncZoneRoleEnum.PARTICIPANT) {
        yield* prepareDevice(testDb, role);
    }

    const { account, seed } = yield* seedCash;

    if (hasPersonalRecords) {
        yield* uploadDevice(testDb, clouds);
        yield* pullAll(deviceB, clouds, 'other-owner-device');
        yield* expectCash(deviceB, PERSONAL_SYNC_ZONE, false);
    } else {
        expect(clouds.personal.inventory(PERSONAL_SYNC_ZONE).size).toBe(0);
    }

    if (includeOfflineExpense) {
        yield* seed.manualExpense({ accountId: account.id, amount: 2_000_000, operatedAt: OPERATED_AT, title: 'Tea' });
        yield* refreshAllBalances(testDb);
        expect(clouds.personal.inventory(PERSONAL_SYNC_ZONE)).not.toContain(yield* readSyncId(testDb, 'Tea'));
    }

    yield* shareAccount(testDb, account.id);
    expect(clouds.household.inventory(HOUSEHOLD_SYNC_ZONE).size).toBe(0);
    yield* makePortableCopy;

    return { account, deviceB, clouds };
});

const backupWithCloudMove = Effect.fnUntraced(function* (includeTea: boolean, role: SyncZoneRoleEnum = SyncZoneRoleEnum.OWNER) {
    const { deviceB, clouds } = yield* backupOfflineShare(includeTea, true, role);
    const cafe = yield* readSyncId(testDb, 'Cafe');
    const cash = yield* firstAccountIdOf(deviceB);

    yield* shareAndUpload(deviceB, clouds, cash);
    expect(clouds.household.inventory(HOUSEHOLD_SYNC_ZONE)).toContain(cafe);

    return { cafe, clouds };
});

const restoreOfflineShare = <E>(clouds: ShareCloudsInterface, fetch: Effect.Effect<unknown, E>) =>
    onRestoredDevice(
        testDb,
        Effect.gen(function* () {
            const reconciliation = yield* SyncRestoreReconciliationService;

            yield* reconciliation.prepare(true);
            yield* fetch;
            const household = clouds.household.inventory(HOUSEHOLD_SYNC_ZONE);

            yield* reconciliation.complete(PERSONAL_SYNC_ZONE, clouds.personal.inventory(PERSONAL_SYNC_ZONE), Effect.succeed(household));
            yield* reconciliation.complete(HOUSEHOLD_SYNC_ZONE, household);
        })
    );

const restoreBothZones = (clouds: ShareCloudsInterface) =>
    restoreOfflineShare(
        clouds,
        Effect.andThen(fullFetch(testDb, clouds.personal, 'restored'), fullFetch(testDb, clouds.household, 'restored'))
    );

const startShareRestore = ({ personal, household }: ShareCloudsInterface) => {
    const context = makeSyncServiceContext(testDb);

    context.store.holder.state = { ...context.store.holder.state, restorePhase: CloudSyncRestorePhaseEnum.PENDING };
    context.transport.behavior.zoneInventory = personal.pull('inventory').flatMap(batch => batch.records.map(openRecord));
    context.transport.behavior.sharedZoneInventory = household.pull('inventory').flatMap(batch => batch.records.map(openRecord));

    const run = Effect.gen(function* () {
        const service = yield* syncService;
        const identity = yield* SyncIdentityRepository;
        const meta = metaWith(yield* identity.ensureLineageId());

        context.transport.behavior.zoneMeta = meta;
        yield* service.reconfigure;
        yield* service.handleFetchedChanges(fetchedEvent([meta]));
        yield* fullFetch(testDb, personal, 'restored');

        return service;
    });

    return {
        context,
        run,
        runUntilRetry: Effect.gen(function* () {
            const service = yield* run;

            yield* service.handleDidFetch({ scope: ICloudSyncScope.PRIVATE });
            expect(context.store.holder.state.restorePhase).toBe(CloudSyncRestorePhaseEnum.FETCHING);

            return service;
        })
    };
};

const restoreEndedShare = Effect.fnUntraced(function* (clouds: ShareCloudsInterface) {
    const { context, run } = startShareRestore(clouds);

    yield* context.run(
        Effect.gen(function* () {
            const service = yield* run;

            yield* fullFetch(testDb, clouds.household, 'restored');
            yield* service.handleDidFetch({ scope: ICloudSyncScope.PRIVATE });
        })
    );
    expect(context.transport.calls.deletedZones).toEqual(['household-zone']);
    expect(context.transport.calls.inventoryRequests).toBe(2);
});

describe('cloud-sync/restore-reset reconciliation', () => {
    it.layer(makeTestDbLayer(null), { excludeTestServices: true })('restored backup against a newer zone', it => {
        it.effect.each([
            { hasPersonalRecords: true, includeTea: false },
            { hasPersonalRecords: true, includeTea: true },
            { hasPersonalRecords: false, includeTea: true }
        ])('keeps an offline account share private until shared again %j', ({ hasPersonalRecords, includeTea }) =>
            Effect.gen(function* () {
                const { account, deviceB, clouds } = yield* backupOfflineShare(includeTea, hasPersonalRecords);

                yield* restoreOfflineShare(clouds, pullAll(testDb, clouds, 'restored'));
                yield* expectCash(testDb, PERSONAL_SYNC_ZONE, includeTea);
                yield* uploadDevice(testDb, clouds);
                expect(clouds.household.inventory(HOUSEHOLD_SYNC_ZONE).size).toBe(0);
                yield* pullAll(deviceB, clouds, 'other-owner-device');
                yield* expectCash(deviceB, PERSONAL_SYNC_ZONE, includeTea);

                yield* shareAndUpload(testDb, clouds, account.id);
                expect(clouds.household.inventory(HOUSEHOLD_SYNC_ZONE)).toContain(account.syncId);
                yield* pullAll(deviceB, clouds, 'other-owner-device');
                yield* pullAll(testDb, clouds, 'restored');

                for (const database of [testDb, deviceB]) {
                    yield* expectCash(database, HOUSEHOLD_SYNC_ZONE, includeTea);
                    expect(yield* readOutboxRows(database)).toEqual([]);
                }
            })
        );

        it.effect.each([false, true])(
            'keeps unsynced Cash private when restoring into a fresh personal zone, Keep this device %s',
            keepThisDevice =>
                Effect.gen(function* () {
                    const { account, clouds, deviceB } = yield* backupOfflineShare(false, false);
                    const context = makeSyncServiceContext(testDb);

                    context.store.holder.state = { ...context.store.holder.state, restorePhase: CloudSyncRestorePhaseEnum.PENDING };
                    context.transport.behavior.zoneMeta = keepThisDevice ? metaWith('another-lineage') : null;
                    yield* context.run(
                        Effect.gen(function* () {
                            const service = yield* syncService;

                            yield* service.reconfigure;

                            if (keepThisDevice) {
                                yield* service.resolveLineageConflict(CloudSyncLineageChoiceEnum.KEEP_THIS_DEVICE);
                            }
                        })
                    );
                    expect(context.transport.calls.deletedZones).toEqual(keepThisDevice ? ['Personal'] : []);
                    expect(context.store.holder.state.restorePhase).toBe(CloudSyncRestorePhaseEnum.NONE);
                    yield* expectCash(testDb, PERSONAL_SYNC_ZONE, false);
                    yield* uploadDevice(testDb, clouds);
                    expect(clouds.household.inventory(HOUSEHOLD_SYNC_ZONE).size).toBe(0);
                    const inventory = clouds.personal.inventory(PERSONAL_SYNC_ZONE);

                    expect(inventory).toContain(account.syncId);
                    expect(inventory).toContain(yield* readSyncId(testDb, 'Cafe'));
                    expect(inventory).toContain(yield* readSyncId(testDb, 'Lunch'));
                    yield* pullAll(deviceB, clouds, 'fresh-owner-device');
                    yield* expectCash(deviceB, PERSONAL_SYNC_ZONE, false);
                })
        );

        it.effect('keeps a late private account out of a restored household after choosing Use iCloud data', () =>
            Effect.gen(function* () {
                yield* startHousehold(SyncZoneRoleEnum.OWNER);
                yield* seedCash;
                yield* onShareDevice(
                    testDb,
                    Effect.flatMap(HouseholdShareService, service => service.setShareEverything(true))
                );
                yield* makePortableCopy;
                const context = makeSyncServiceContext(testDb);

                context.store.holder.state = { ...context.store.holder.state, restorePhase: CloudSyncRestorePhaseEnum.PENDING };
                context.transport.behavior.zoneMeta = metaWith('another-lineage');
                yield* context.run(
                    Effect.gen(function* () {
                        const service = yield* syncService;

                        yield* service.reconfigure;
                        yield* service.resolveLineageConflict(CloudSyncLineageChoiceEnum.USE_ICLOUD_DATA);
                        yield* new TestSeedService(testDb).account({ title: 'Secret' });
                        yield* service.drain;
                    })
                );
                expect(context.store.holder.state.restorePhase).toBe(CloudSyncRestorePhaseEnum.NONE);
                yield* expectTitleZones(testDb, 'accounts', [['Secret', PERSONAL_SYNC_ZONE]]);
                expect(context.transport.calls.savedBatches.flat().some(record => record.zoneName === 'household-zone')).toBe(false);
            })
        );

        it.effect.each(['before', 'after'] as const)('keeps Cash private when created %s enabling share everything', timing =>
            Effect.gen(function* () {
                const { clouds } = yield* startHousehold(SyncZoneRoleEnum.OWNER);
                const joint = yield* new TestSeedService(testDb).account({ title: 'Joint' });

                yield* shareAndUpload(testDb, clouds, joint.id);
                const inventory = clouds.household.inventory(HOUSEHOLD_SYNC_ZONE);
                expect(inventory).toContain(joint.syncId);

                const enable = onShareDevice(
                    testDb,
                    Effect.flatMap(HouseholdShareService, service => service.setShareEverything(true))
                );

                yield* timing === 'before' ? Effect.andThen(seedCash, enable) : Effect.andThen(enable, seedCash);
                yield* expectTitleZones(testDb, 'accounts', [
                    ['Cash', timing === 'before' ? HOUSEHOLD_SYNC_ZONE : PERSONAL_SYNC_ZONE],
                    ['Joint', HOUSEHOLD_SYNC_ZONE]
                ]);
                yield* makePortableCopy;
                yield* restoreOfflineShare(clouds, pullAll(testDb, clouds, 'restored'));
                yield* uploadDevice(testDb, clouds);

                expect(clouds.household.inventory(HOUSEHOLD_SYNC_ZONE)).toEqual(inventory);
                yield* expectTitleZones(testDb, 'accounts', [
                    ['Cash', PERSONAL_SYNC_ZONE],
                    ['Joint', HOUSEHOLD_SYNC_ZONE]
                ]);
                yield* assertStoredBalancesMatchLedger(testDb);
            })
        );

        it.effect('keeps a merged refund source and its tag private when reversing an offline share', () =>
            Effect.gen(function* () {
                const { clouds, phone, account } = yield* seedOwnerCash;
                const {
                    refunds: [refund]
                } = yield* phone.seed.refundedExpense({
                    accountId: account.id,
                    expenseAmount: 5_000_000,
                    refundAmounts: [2_000_000]
                });
                const tag = yield* phone.seed.tag('Private refund');

                yield* phone.seed.transactionTag(refund.id, tag.id);
                yield* phone.refresh;
                yield* phone.mergeRefund();
                yield* shareAccount(testDb, account.id);
                yield* reconcileDevice(testDb);
                yield* makePortableCopy;
                yield* restoreOfflineShare(clouds, pullAll(testDb, clouds, 'restored'));
                expect(
                    yield* testDb.$client.unsafe(`SELECT sync_zone, tag_id FROM transaction_tags WHERE transaction_id = ?`, [refund.id])
                ).toEqual([{ sync_zone: PERSONAL_SYNC_ZONE, tag_id: tag.id }]);
                yield* uploadDevice(testDb, clouds);

                expect(clouds.household.pull('member')).toEqual([]);
                expect(clouds.personal.inventory(PERSONAL_SYNC_ZONE)).toContain(refund.syncId);
                yield* assertStoredBalancesMatchLedger(testDb);
            })
        );

        it.effect.each(['shared', 'unshared', 'with embeddings'] as const)(
            'keeps private categories and tags out of uploads when backed up %s',
            state =>
                Effect.gen(function* () {
                    const { clouds } = yield* startHousehold(SyncZoneRoleEnum.OWNER);
                    const seed = new TestSeedService(testDb);
                    const account = yield* seed.account({ title: 'Cash' });
                    const parent = yield* seed.category('Private parent');
                    const category = yield* seed.category('Private category');
                    const tag = yield* seed.tag('Private tag');
                    const detached = yield* seed.tag('Detached tag');

                    yield* testDb.$client.unsafe(`UPDATE categories SET parent_id = ? WHERE id = ?`, [parent.id, category.id]);
                    const expense = yield* seed.manualExpense({
                        accountId: account.id,
                        amount: 5_000_000,
                        operatedAt: OPERATED_AT,
                        categoryId: category.id
                    });

                    yield* seed.transactionTag(expense.id, tag.id);
                    yield* seed.transactionTag(expense.id, detached.id);
                    yield* refreshAllBalances(testDb);
                    yield* shareAccount(testDb, account.id);
                    const labels = yield* testDb.$client.unsafe<{ readonly syncId: string }>(
                        `SELECT sync_id AS syncId FROM categories WHERE sync_zone = ? UNION ALL SELECT sync_id FROM tags WHERE sync_zone = ?`,
                        [HOUSEHOLD_SYNC_ZONE, HOUSEHOLD_SYNC_ZONE]
                    );

                    expect(labels).toHaveLength(4);
                    yield* testDb.$client.unsafe(
                        `DELETE FROM transaction_tags WHERE tag_id IN (SELECT id FROM tags WHERE title = 'Detached tag')`
                    );

                    if (state === 'unshared') {
                        yield* onShareDevice(
                            testDb,
                            Effect.flatMap(HouseholdShareService, service => service.unshareAccount(account.id))
                        );
                        yield* testDb.$client.unsafe(`UPDATE tags SET title = 'Renamed private tag' WHERE id = ?`, [detached.id]);
                    }

                    if (state === 'with embeddings') {
                        yield* testDb.$client.unsafe(
                            `INSERT INTO merchant_embeddings (title, category_id) SELECT 'Cafe', category_id FROM transaction_entries`
                        );
                        yield* testDb.$client.unsafe(
                            `INSERT INTO comment_embeddings (comment, category_id) SELECT 'Coffee', category_id FROM transaction_entries`
                        );
                    } else {
                        yield* makePortableCopy;
                    }

                    yield* restoreOfflineShare(clouds, pullAll(testDb, clouds, 'restored'));
                    yield* uploadDevice(testDb, clouds);
                    expect(clouds.household.pull('member')).toEqual([]);
                    expect(
                        yield* testDb.$client.unsafe(
                            `SELECT c.id AS category, c.parent_id AS parent, tt.tag_id AS tag FROM transaction_entries e
                        JOIN categories c ON c.id = e.category_id JOIN transaction_tags tt ON tt.transaction_id = e.transaction_id`
                        )
                    ).toEqual([{ category: category.id, parent: parent.id, tag: tag.id }]);
                    yield* assertStoredBalancesMatchLedger(testDb);
                })
        );

        it.effect('reapplies the confirmed account title after an offline rename with an unsent expense', () =>
            Effect.gen(function* () {
                const { clouds } = yield* startHousehold(SyncZoneRoleEnum.OWNER);
                const seed = new TestSeedService(testDb);
                const joint = yield* seed.account({ title: 'Joint' });

                yield* shareAndUpload(testDb, clouds, joint.id);
                yield* testDb.$client.unsafe("UPDATE accounts SET title = 'Offline' WHERE id = ?", [joint.id]);
                yield* seed.manualExpense({ accountId: joint.id, amount: 5_000_000, operatedAt: OPERATED_AT, title: 'Therapy' });
                yield* refreshAllBalances(testDb);
                yield* reconcileDevice(testDb);
                yield* makePortableCopy;
                yield* restoreBothZones(clouds);
                yield* expectTitleZones(testDb, 'accounts', [['Joint', HOUSEHOLD_SYNC_ZONE]]);
                yield* expectTitleZones(testDb, 'transactions', [['Therapy', HOUSEHOLD_SYNC_ZONE]]);
            })
        );

        it.effect.each([
            'own',
            'legacy owner',
            'before alignment',
            'adjustment',
            'other member',
            'already uploaded',
            'uploaded after backup'
        ] as const)('keeps offline label copies out of a recreated household after its confirmed account disappears, %s', state =>
            Effect.gen(function* () {
                const { clouds, deviceB } = yield* startHousehold(SyncZoneRoleEnum.OWNER);
                const seed = new TestSeedService(testDb);
                const joint = yield* seed.account({ title: 'Joint' });
                const recover = state === 'own' || state === 'legacy owner' || state === 'before alignment' || state === 'adjustment';

                yield* testDb.$client.unsafe('UPDATE settings SET cloud_user_record_name = ?', [state === 'legacy owner' ? null : 'Owner']);
                if (state !== 'legacy owner') {
                    yield* seed.manualExpense({ accountId: joint.id, amount: 3_000_000, operatedAt: OPERATED_AT, title: 'Deleted' });
                }

                yield* shareAndUpload(testDb, clouds, joint.id);
                expect(clouds.household.inventory(HOUSEHOLD_SYNC_ZONE)).toContain(joint.syncId);
                if (state !== 'legacy owner') {
                    expect(clouds.household.inventory(HOUSEHOLD_SYNC_ZONE)).toContain(yield* readSyncId(testDb, 'Deleted'));
                }

                const category = yield* seed.category('Therapy');
                const tag = yield* seed.tag('Private appointment');
                const expense = yield* seed.manualExpense({
                    accountId: joint.id,
                    amount: 5_000_000,
                    operatedAt: OPERATED_AT,
                    categoryId: category.id,
                    title: 'Therapy'
                });

                yield* seed.transactionTag(expense.id, tag.id);
                if (state === 'adjustment') {
                    const adjustment = yield* seed.manualExpense({
                        accountId: joint.id,
                        amount: 1_000_000,
                        operatedAt: OPERATED_AT,
                        title: 'Adjustment'
                    });

                    yield* testDb.$client.unsafe("UPDATE transactions SET type = 'ADJUSTMENT' WHERE id = ?", [adjustment.id]);
                }

                yield* refreshAllBalances(testDb);
                if (state !== 'before alignment') {
                    yield* reconcileDevice(testDb);
                }

                if (state === 'other member') {
                    yield* testDb.$client.unsafe("UPDATE settings SET cloud_user_record_name = 'Other'");
                }

                if (state === 'already uploaded') {
                    yield* uploadDevice(testDb, clouds);
                }

                if (state === 'uploaded after backup') {
                    const upload = uploadDevice(testDb, clouds).pipe(Effect.andThen(Effect.fail('restore backup')));

                    expect(yield* onRestoredDevice(testDb, Db.transaction(upload).pipe(Effect.flip))).toBe('restore backup');
                    expect(clouds.personal.inventory(PERSONAL_SYNC_ZONE)).toContain(expense.syncId);
                    expect(clouds.household.inventory(HOUSEHOLD_SYNC_ZONE)).toContain(expense.syncId);
                }

                yield* makePortableCopy;
                const recreated = { ...clouds, household: new FakeCloudTransport() };
                const expectLabels = (database: DB, zone: string) =>
                    Effect.gen(function* () {
                        expect(
                            yield* database.$client.unsafe(
                                `SELECT category.title AS category, tag.title AS tag, entry.amount FROM transaction_entries entry
                        JOIN categories category ON category.id = entry.category_id
                        JOIN transaction_tags link ON link.transaction_id = entry.transaction_id JOIN tags tag ON tag.id = link.tag_id
                        WHERE category.sync_zone = ? AND tag.sync_zone = ? AND entry.sync_zone = ?`,
                                [zone, zone, zone]
                            )
                        ).toEqual([{ category: 'Therapy', tag: 'Private appointment', amount: 5_000_000 }]);
                    });

                yield* restoreOfflineShare(
                    recreated,
                    Effect.gen(function* () {
                        yield* onRestoredDevice(
                            testDb,
                            Effect.flatMap(SyncRestoreReconciliationService, service => service.prepare(false))
                        );
                        const shared = yield* onShareDevice(
                            testDb,
                            Effect.flatMap(HouseholdShareService, service => service.findSharedAccountIds)
                        );

                        expect(shared).toEqual(state === 'other member' ? [] : [joint.id]);
                        yield* fullFetch(testDb, clouds.personal, 'restored');
                        yield* expectLabels(testDb, state === 'before alignment' ? PERSONAL_SYNC_ZONE : HOUSEHOLD_SYNC_ZONE);
                    })
                );

                if (recover) {
                    const syncId = joint.syncId ?? '';
                    const stored = yield* testDb.query.SyncRecordEntityTable.findFirst({ where: { syncZone: PERSONAL_SYNC_ZONE, syncId } });

                    expect(stored?.systemFields).toBe(clouds.personal.latestSystemFields(PERSONAL_SYNC_ZONE, syncId));
                }

                recreated.personal.isStrict = true;
                yield* uploadDevice(testDb, recreated);
                expect(recreated.household.pull('member')).toEqual([]);
                yield* pullAll(deviceB, recreated, 'fresh-owner');
                const recoveredTitles = state === 'adjustment' ? ['Adjustment', 'Therapy'] : ['Therapy'];

                for (const database of [testDb, deviceB]) {
                    yield* expectTitleZones(database, 'accounts', recover ? [['Joint', PERSONAL_SYNC_ZONE]] : []);
                    yield* expectTitleZones(
                        database,
                        'transactions',
                        recover ? recoveredTitles.map(title => [title, PERSONAL_SYNC_ZONE] as const) : []
                    );
                    if (recover) {
                        yield* expectLabels(database, PERSONAL_SYNC_ZONE);
                    }
                    yield* assertStoredBalancesMatchLedger(database);
                }
            })
        );

        it.effect(
            'turns off share everything for a budget-only backup and keeps a later private account and an unrelated household tag',
            () =>
                Effect.gen(function* () {
                    const { clouds, deviceB } = yield* startHousehold(SyncZoneRoleEnum.OWNER);
                    const budget = yield* seedFamilyBudget;
                    const tag = yield* new TestSeedService(testDb).tag('Private budget');

                    yield* testDb.$client.unsafe(`UPDATE budgets SET tag_id = ? WHERE id = ?`, [tag.id, budget.id]);
                    yield* onShareDevice(
                        testDb,
                        Effect.flatMap(HouseholdShareService, service =>
                            service.setShareEverything(true).pipe(Effect.andThen(service.shareBudget(budget.id)))
                        )
                    );
                    yield* testDb.$client.unsafe(
                        `INSERT INTO tags (sync_id, sync_zone, title, created_at) SELECT 'unused', ?, title, created_at FROM tags WHERE id = ?`,
                        [HOUSEHOLD_SYNC_ZONE, tag.id]
                    );
                    yield* makePortableCopy;
                    yield* new TestSeedService(deviceB).account({ title: 'Secret' });
                    yield* uploadDevice(deviceB, clouds);
                    yield* restoreOfflineShare(clouds, pullAll(testDb, clouds, 'restored'));
                    yield* makePortableCopy;
                    yield* restoreOfflineShare(clouds, pullAll(testDb, clouds, 'restored-again'));
                    yield* uploadDevice(testDb, clouds);

                    expect(clouds.household.inventory(HOUSEHOLD_SYNC_ZONE)).toEqual(new Set(['unused']));
                    yield* expectTitleZones(testDb, 'accounts', [['Secret', PERSONAL_SYNC_ZONE]]);
                    expect(yield* testDb.$client.unsafe(`SELECT sync_zone, tag_id FROM budgets`)).toEqual([
                        { sync_zone: PERSONAL_SYNC_ZONE, tag_id: tag.id }
                    ]);
                    expect(yield* testDb.$client.unsafe(`SELECT household_share_everything FROM settings`)).toEqual([
                        { household_share_everything: 0 }
                    ]);
                })
        );

        it.effect('preserves a new explicit share during a resumed restore', () =>
            Effect.gen(function* () {
                const { account, clouds } = yield* backupOfflineShare(false, false);

                yield* onRestoredDevice(
                    testDb,
                    Effect.flatMap(SyncRestoreReconciliationService, service => service.prepare(true))
                );
                yield* shareAccount(testDb, account.id);
                yield* onRestoredDevice(
                    testDb,
                    Effect.flatMap(SyncRestoreReconciliationService, service => service.prepare(false))
                );
                yield* uploadDevice(testDb, clouds);
                expect(clouds.household.inventory(HOUSEHOLD_SYNC_ZONE)).toContain(account.syncId);
                yield* expectCash(testDb, HOUSEHOLD_SYNC_ZONE, false);
            })
        );

        it.effect.each(['active', 'ended'] as const)(
            'respects a personal deletion and keeps an offline expense when restoring a share with an %s household',
            household =>
                Effect.gen(function* () {
                    const { deviceB, clouds } = yield* backupOfflineShare(true);
                    const cafeSyncId = yield* readSyncId(deviceB, 'Cafe');

                    expect(clouds.personal.inventory(PERSONAL_SYNC_ZONE)).toContain(cafeSyncId);
                    clouds.personal.remove('Transaction', PERSONAL_SYNC_ZONE, cafeSyncId);
                    yield* pullAll(deviceB, clouds, 'other-owner-device');
                    expect(yield* readTitles(deviceB)).toEqual(['Lunch']);
                    expect(yield* readTitles(testDb)).toEqual(['Cafe', 'Lunch', 'Tea']);

                    yield* household === 'active'
                        ? restoreOfflineShare(clouds, fullFetch(testDb, clouds.personal, 'restored'))
                        : restoreEndedShare(clouds);
                    expect(yield* readTitles(testDb)).toEqual(['Lunch', 'Tea']);
                    yield* assertStoredBalancesMatchLedger(testDb);
                    yield* uploadDevice(testDb, clouds);
                    expect(clouds.household.inventory(HOUSEHOLD_SYNC_ZONE)).not.toContain(cafeSyncId);
                    expect(clouds.personal.inventory(PERSONAL_SYNC_ZONE)).not.toContain(cafeSyncId);

                    for (const [database, deviceId] of [
                        [testDb, 'restored'],
                        [deviceB, 'other-owner-device']
                    ] as const) {
                        yield* pullAll(database, clouds, deviceId);
                        expect(yield* readTitles(database)).toEqual(['Lunch', 'Tea']);
                        yield* assertStoredBalancesMatchLedger(database);
                    }
                })
        );

        it.effect.each(['active', 'ended'] as const)(
            'respects a personal deletion without discarding a transaction already moved to an %s household',
            household =>
                Effect.gen(function* () {
                    const { cafe, clouds } = yield* backupWithCloudMove(false);

                    clouds.personal.remove('Transaction', PERSONAL_SYNC_ZONE, cafe);
                    yield* household === 'active'
                        ? restoreOfflineShare(clouds, fullFetch(testDb, clouds.personal, 'restored'))
                        : restoreEndedShare(clouds);

                    expect(yield* readTitles(testDb)).toEqual(['Cafe', 'Lunch']);
                    yield* assertStoredBalancesMatchLedger(testDb);

                    if (household === 'active') {
                        yield* pullAll(testDb, clouds, 'restored');
                        yield* expectCash(testDb, HOUSEHOLD_SYNC_ZONE, false);
                    } else {
                        yield* expectCash(testDb, PERSONAL_SYNC_ZONE, false);
                    }
                })
        );

        it.effect.each([true, false])('respects a household deletion event during restore after inventory failure %s', afterFailure =>
            Effect.gen(function* () {
                const { clouds } = yield* backupOfflineShare(true);
                const cafe = yield* readSyncId(testDb, 'Cafe');

                clouds.personal.remove('Transaction', PERSONAL_SYNC_ZONE, cafe);
                const { context, run } = startShareRestore(clouds);
                const { behavior, calls } = context.transport;

                yield* context.run(
                    Effect.gen(function* () {
                        const service = yield* run;

                        if (afterFailure) {
                            behavior.failingInventoryZone = 'household-zone';
                            yield* service.handleDidFetch({ scope: ICloudSyncScope.PRIVATE });
                            expect(context.store.holder.state.restorePhase).toBe(CloudSyncRestorePhaseEnum.FETCHING);
                        }

                        yield* service.handleZoneChange({
                            scope: ICloudSyncScope.PRIVATE,
                            deleted: [
                                { zoneName: 'household-zone', ownerName: '__defaultOwner__', reason: ICloudZoneChangeReason.DELETED }
                            ],
                            modified: []
                        });
                        expect(context.store.holder.state.restorePhase).toBe(CloudSyncRestorePhaseEnum.FETCHING);
                        yield* service.handleDidFetch({ scope: ICloudSyncScope.PRIVATE });
                    })
                );
                expect(context.store.holder.state.restorePhase).toBe(CloudSyncRestorePhaseEnum.NONE);
                expect(yield* readTitles(testDb)).toEqual(['Lunch', 'Tea']);
                expect(calls.savedBatches.flat().map(record => record.recordName)).not.toContain(cafe);
                yield* assertStoredBalancesMatchLedger(testDb);
            })
        );

        it.effect.each(['registered', 'discovered at startup', 'discovered during restore'] as const)(
            'keeps a confirmed participant move when the private fetch finishes first, %s',
            registration =>
                Effect.gen(function* () {
                    const { cafe, clouds } = yield* backupWithCloudMove(false, SyncZoneRoleEnum.PARTICIPANT);

                    clouds.personal.remove('Transaction', PERSONAL_SYNC_ZONE, cafe);
                    const { context, run } = startShareRestore(clouds);
                    const { behavior } = context.transport;

                    if (registration !== 'registered') {
                        yield* testDb.$client.unsafe('DELETE FROM sync_zone_registry WHERE zone_label = ?', [HOUSEHOLD_SYNC_ZONE]);
                    }

                    const joined = { zoneName: registration === 'registered' ? 'household-zone' : 'Household', ownerName: 'Bob' };
                    behavior.joinedHousehold = registration === 'discovered during restore' ? null : joined;
                    behavior.participants = participantsFor(ICloudParticipantRole.OWNER, ICloudParticipantRole.PRIVATE_USER);
                    yield* context.run(
                        Effect.gen(function* () {
                            const service = yield* run;

                            if (registration === 'discovered during restore') {
                                behavior.joinedHousehold = joined;
                                yield* service.discoverHousehold;
                                yield* testDb.$client.unsafe(
                                    "INSERT INTO tags(sync_id, sync_zone, title, title_search) VALUES ('late-tag', ?, 'Late', 'late')",
                                    [HOUSEHOLD_SYNC_ZONE]
                                );
                                yield* service.drain;
                                expect(context.transport.calls.sharedSavedBatches).toEqual([]);
                            }

                            yield* service.handleDidFetch({ scope: ICloudSyncScope.PRIVATE });
                            expect(context.store.holder.state.restorePhase).toBe(CloudSyncRestorePhaseEnum.FETCHING);
                            expect(yield* readTitles(testDb)).toEqual(['Cafe', 'Lunch']);
                            yield* fullFetch(testDb, clouds.household, 'restored');
                            yield* service.handleDidFetch({ scope: ICloudSyncScope.SHARED });
                        })
                    );
                    expect(context.store.holder.state.restorePhase).toBe(CloudSyncRestorePhaseEnum.NONE);
                    yield* expectCash(testDb, HOUSEHOLD_SYNC_ZONE, false);
                })
        );

        it.effect.each([
            { role: SyncZoneRoleEnum.OWNER, moved: true },
            { role: SyncZoneRoleEnum.PARTICIPANT, moved: true },
            { role: SyncZoneRoleEnum.OWNER, moved: false },
            { role: SyncZoneRoleEnum.PARTICIPANT, moved: false }
        ])('replaces a stale registration when a different owner now shares the zone %j', ({ role, moved }) =>
            Effect.gen(function* () {
                const { clouds } = yield* moved ? backupWithCloudMove(true, role) : backupOfflineShare(true, true, role);

                if (moved) {
                    clouds.personal.remove('Transaction', PERSONAL_SYNC_ZONE, yield* readSyncId(testDb, 'Cafe'));
                }

                const { context, run } = startShareRestore(clouds);
                const { behavior, calls } = context.transport;
                const joinedInventory = behavior.sharedZoneInventory;

                yield* testDb.$client.unsafe("UPDATE sync_zone_registry SET zone_name = 'Household' WHERE zone_label = ?", [
                    HOUSEHOLD_SYNC_ZONE
                ]);
                behavior.participants = participantsFor(ICloudParticipantRole.OWNER, ICloudParticipantRole.PRIVATE_USER);
                behavior.joinedHousehold = { zoneName: 'Household', ownerName: 'Carol' };
                behavior.sharedZoneInventory = [];
                yield* context.run(
                    Effect.gen(function* () {
                        const service = yield* run;

                        yield* service.handleDidFetch({ scope: ICloudSyncScope.PRIVATE });
                        expect(calls.sharedStarted).toEqual([null]);
                        behavior.sharedZoneInventory = joinedInventory;
                        behavior.failingInventoryZone = moved ? 'Household' : 'Personal';
                        yield* service.handleDidFetch({ scope: ICloudSyncScope.SHARED });
                        expect(context.store.holder.state.restorePhase).toBe(CloudSyncRestorePhaseEnum.FETCHING);
                        expect(calls.savedBatches).toEqual([]);
                        yield* expectCash(testDb, PERSONAL_SYNC_ZONE, true);

                        behavior.failingInventoryZone = null;
                        yield* fullFetch(testDb, clouds.household, 'restored');
                        yield* service.handleDidFetch({ scope: ICloudSyncScope.SHARED });
                    })
                );
                expect(
                    yield* testDb.$client.unsafe('SELECT owner_name FROM sync_zone_registry WHERE zone_label = ?', [HOUSEHOLD_SYNC_ZONE])
                ).toEqual([{ owner_name: 'Carol' }]);
                expect(context.store.holder.state.restorePhase).toBe(CloudSyncRestorePhaseEnum.NONE);
                expect(
                    calls.savedBatches
                        .flat()
                        .filter(record => record.recordType === 'Account' && record.encryptedFields['movedTo'] !== HOUSEHOLD_SYNC_ZONE)
                ).toEqual([]);
                yield* expectCash(testDb, moved ? HOUSEHOLD_SYNC_ZONE : PERSONAL_SYNC_ZONE, true);
            })
        );

        it.effect('retries discovery after losing a participant zone and replays private changes for the new owner', () =>
            Effect.gen(function* () {
                const { cafe, clouds } = yield* backupWithCloudMove(true, SyncZoneRoleEnum.PARTICIPANT);

                clouds.personal.remove('Transaction', PERSONAL_SYNC_ZONE, cafe);
                const { context, run } = startShareRestore(clouds);
                const { behavior, calls } = context.transport;

                behavior.joinedHousehold = { zoneName: 'household-zone', ownerName: 'Bob' };
                yield* context.run(
                    Effect.gen(function* () {
                        const service = yield* run;

                        behavior.joinedHousehold = null;
                        behavior.isParticipantLookupFailing = true;
                        yield* service.handleZoneChange({
                            scope: ICloudSyncScope.SHARED,
                            deleted: [{ zoneName: 'household-zone', ownerName: 'Bob', reason: ICloudZoneChangeReason.ACCESS_LOST }],
                            modified: []
                        });
                        yield* service.handleStateSerialization({ scope: ICloudSyncScope.PRIVATE, stateSerialization: 'advanced' });
                        yield* service.handleDidFetch({ scope: ICloudSyncScope.PRIVATE });
                        expect(context.store.holder.state.restorePhase).toBe(CloudSyncRestorePhaseEnum.FETCHING);
                        expect(calls.savedBatches).toEqual([]);
                        behavior.isParticipantLookupFailing = false;
                        behavior.ownedHousehold = { zoneName: 'Household', shareRecordName: 'share' };
                        yield* service.handleDidFetch({ scope: ICloudSyncScope.PRIVATE });
                        expect(calls.started).toEqual([null, null]);
                        expect(context.store.holder.state.restorePhase).toBe(CloudSyncRestorePhaseEnum.FETCHING);
                        yield* service.handleFetchedChanges(
                            fetchedEvent([metaWith(yield* (yield* SyncIdentityRepository).ensureLineageId())])
                        );
                        yield* fullFetch(testDb, clouds.household, 'restored');
                        yield* service.handleDidFetch({ scope: ICloudSyncScope.PRIVATE });
                    })
                );
                expect(context.store.holder.state.restorePhase).toBe(CloudSyncRestorePhaseEnum.NONE);
                yield* expectCash(testDb, HOUSEHOLD_SYNC_ZONE, true);
            })
        );

        it.effect.each(['missing inventory', 'access lost'] as const)(
            'finishes a participant restore after a transient inventory failure followed by %s',
            ending =>
                Effect.gen(function* () {
                    const { clouds } = yield* backupOfflineShare(true, true, SyncZoneRoleEnum.PARTICIPANT);

                    clouds.personal.remove('Transaction', PERSONAL_SYNC_ZONE, yield* readSyncId(testDb, 'Cafe'));
                    const { context, run } = startShareRestore(clouds);
                    const { behavior, calls } = context.transport;

                    behavior.joinedHousehold = { zoneName: 'household-zone', ownerName: 'Bob' };
                    behavior.participants = participantsFor(ICloudParticipantRole.OWNER, ICloudParticipantRole.PRIVATE_USER);
                    behavior.failingInventoryZone = 'household-zone';
                    yield* context.run(
                        Effect.gen(function* () {
                            const service = yield* run;

                            yield* service.handleDidFetch({ scope: ICloudSyncScope.PRIVATE });
                            yield* service.handleDidFetch({ scope: ICloudSyncScope.SHARED });
                            expect(context.store.holder.state.restorePhase).toBe(CloudSyncRestorePhaseEnum.FETCHING);
                            expect(calls.sharedStopped).toBe(0);
                            yield* expectCash(testDb, PERSONAL_SYNC_ZONE, true);

                            if (ending === 'missing inventory') {
                                behavior.inventoryError = ICloudErrorCode.ZONE_NOT_FOUND;
                                yield* service.handleDidFetch({ scope: ICloudSyncScope.SHARED });
                            } else {
                                behavior.joinedHousehold = null;
                                behavior.participants = [];
                                yield* Effect.yieldNow;
                                const requests = calls.syncedScopes.length;

                                yield* service.handleZoneChange({
                                    scope: ICloudSyncScope.SHARED,
                                    deleted: [{ zoneName: 'household-zone', ownerName: 'Bob', reason: ICloudZoneChangeReason.ACCESS_LOST }],
                                    modified: []
                                });
                                yield* Effect.yieldNow;
                                expect(calls.syncedScopes.slice(requests)).toEqual([ICloudSyncScope.PRIVATE]);
                                yield* service.handleDidFetch({ scope: ICloudSyncScope.PRIVATE });
                            }
                        })
                    );
                    expect(context.store.holder.state.restorePhase).toBe(CloudSyncRestorePhaseEnum.NONE);
                    expect(calls.sharedStopped).toBe(1);
                    expect(calls.deletedZones).toEqual([]);
                    expect(yield* readTitles(testDb)).toEqual(['Lunch', 'Tea']);
                    yield* assertStoredBalancesMatchLedger(testDb);
                })
        );

        it.effect('reconciles on the first fetch when cleanup discovers an active owner household before startup', () =>
            Effect.gen(function* () {
                const { clouds } = yield* backupOfflineShare(true);
                const { context, run } = startShareRestore(clouds);
                const { behavior, calls } = context.transport;

                yield* testDb.$client.unsafe('DELETE FROM sync_zone_registry WHERE zone_label = ?', [HOUSEHOLD_SYNC_ZONE]);
                context.store.holder.state = { ...context.store.holder.state, isHouseholdCleanupPending: true };
                behavior.ownedHousehold = { zoneName: 'Household', shareRecordName: 'share' };
                behavior.participants = participantsFor(ICloudParticipantRole.OWNER, ICloudParticipantRole.PRIVATE_USER);
                yield* context.run(Effect.flatMap(run, service => service.handleDidFetch({ scope: ICloudSyncScope.PRIVATE })));
                expect(context.store.holder.state.isHouseholdCleanupPending).toBe(false);
                expect(context.store.holder.state.restorePhase).toBe(CloudSyncRestorePhaseEnum.NONE);
                expect(calls.deletedZones).toEqual([]);
                yield* expectCash(testDb, PERSONAL_SYNC_ZONE, true);
            })
        );

        it.effect.each([false, true])(
            'respects a personal deletion when another member shared a payment with the same id, same account id %s',
            sameAccountId =>
                Effect.gen(function* () {
                    const { account, deviceB, clouds } = yield* backupOfflineShare(true);
                    const cafe = yield* readSyncId(testDb, 'Cafe');
                    const cash = account.syncId ?? '';
                    const personalTitles = sameAccountId ? ['Tea'] : ['Lunch', 'Tea'];

                    clouds.personal.remove('Transaction', PERSONAL_SYNC_ZONE, cafe);
                    yield* prepareDevice(deviceB, SyncZoneRoleEnum.PARTICIPANT);
                    yield* testDb.$client.unsafe("UPDATE settings SET cloud_user_record_name = 'Me'");
                    yield* deviceB.$client.unsafe("UPDATE settings SET cloud_user_record_name = 'Bob'");
                    const other = yield* seedPersonalLedger(deviceB, 'Bob', 3_000_000);

                    if (sameAccountId) {
                        clouds.personal.remove('Account', PERSONAL_SYNC_ZONE, cash);
                        clouds.personal.remove('Transaction', PERSONAL_SYNC_ZONE, yield* readSyncId(testDb, 'Lunch'));
                        yield* deviceB.$client.unsafe("UPDATE sync_outbox SET sync_id = ? WHERE record_type = 'Account'", [cash]);
                        yield* deviceB.$client.unsafe('UPDATE accounts SET sync_id = ?', [cash]);
                    }

                    yield* deviceB.$client.unsafe("UPDATE sync_outbox SET sync_id = ? WHERE record_type = 'Transaction'", [cafe]);
                    yield* deviceB.$client.unsafe('UPDATE transactions SET sync_id = ?', [cafe]);
                    yield* shareAndUpload(
                        deviceB,
                        { personal: new FakeCloudTransport(), household: clouds.household, userName: 'Bob' },
                        other.id
                    );
                    expect(clouds.household.inventory(HOUSEHOLD_SYNC_ZONE)).toContain(cafe);
                    yield* restoreBothZones(clouds);
                    yield* expectTitleZones(testDb, 'accounts', [
                        ['Bob', HOUSEHOLD_SYNC_ZONE],
                        ['Cash', PERSONAL_SYNC_ZONE]
                    ]);
                    expect(yield* readTitles(testDb)).toEqual(['Bob lunch', ...personalTitles]);
                    yield* assertStoredBalancesMatchLedger(testDb);
                    yield* uploadDevice(testDb, clouds);
                    expect(clouds.personal.inventory(PERSONAL_SYNC_ZONE)).toContain(cash);
                    yield* prepareDevice(deviceB, SyncZoneRoleEnum.OWNER);
                    yield* fullFetch(deviceB, clouds.personal, 'fresh-owner');
                    yield* expectTitleZones(deviceB, 'accounts', [['Cash', PERSONAL_SYNC_ZONE]]);
                    expect(yield* readTitles(deviceB)).toEqual(personalTitles);
                    yield* assertStoredBalancesMatchLedger(deviceB);
                })
        );

        it.effect('respects a personal deletion when the household inventory still lists the archived payment', () =>
            Effect.gen(function* () {
                const { deviceB, clouds } = yield* backupOfflineShare(true);
                const cafe = yield* readSyncId(testDb, 'Cafe');
                const cash = yield* firstAccountIdOf(deviceB);

                yield* shareAndUpload(deviceB, clouds, cash);
                yield* deviceB.$client.unsafe('UPDATE transactions SET deleted_at = unixepoch() WHERE sync_id = ?', [cafe]);
                yield* refreshAllBalances(deviceB);
                yield* uploadDevice(deviceB, clouds);
                clouds.personal.remove('Transaction', PERSONAL_SYNC_ZONE, cafe);
                expect(clouds.household.inventory(HOUSEHOLD_SYNC_ZONE)).toContain(cafe);
                yield* restoreBothZones(clouds);
                expect(yield* readTitles(testDb)).toEqual(['Lunch', 'Tea']);
                yield* assertStoredBalancesMatchLedger(testDb);
            })
        );

        it.effect.each([
            { pendingMove: false, includeTea: false },
            { pendingMove: false, includeTea: true },
            { pendingMove: true, includeTea: false },
            { pendingMove: true, includeTea: true }
        ])('retains a deleted account only for a never-synced expense %j', ({ pendingMove, includeTea }) =>
            Effect.gen(function* () {
                const { account, deviceB, clouds } = yield* backupOfflineShare(includeTea);
                const syncId = account.syncId ?? '';
                const zone = pendingMove ? HOUSEHOLD_SYNC_ZONE : PERSONAL_SYNC_ZONE;

                if (pendingMove) {
                    yield* shareAndUpload(deviceB, clouds, yield* firstAccountIdOf(deviceB));
                }

                clouds[zone].remove('Account', zone, syncId);
                clouds[zone].remove('Transaction', zone, yield* readSyncId(testDb, 'Cafe'));
                clouds[zone].remove('Transaction', zone, yield* readSyncId(testDb, 'Lunch'));
                expect(clouds.personal.inventory(PERSONAL_SYNC_ZONE).has(syncId)).toBe(pendingMove);
                yield* restoreOfflineShare(clouds, fullFetch(testDb, clouds.personal, 'restored'));
                yield* expectTitleZones(testDb, 'accounts', includeTea ? [['Cash', PERSONAL_SYNC_ZONE]] : []);
                expect(yield* readTitles(testDb)).toEqual(includeTea ? ['Tea'] : []);
                yield* assertStoredBalancesMatchLedger(testDb);

                if (includeTea) {
                    if (pendingMove) {
                        const stored = yield* testDb.query.SyncRecordEntityTable.findFirst({
                            where: { syncZone: PERSONAL_SYNC_ZONE, syncId }
                        });

                        expect(stored?.systemFields).toBe(clouds.personal.latestSystemFields(PERSONAL_SYNC_ZONE, syncId));
                    }

                    clouds.personal.isStrict = true;
                    const { saves } = yield* uploadDevice(testDb, clouds);
                    const saved = saves.flatMap(save => save.records).find(record => record.recordName === syncId);

                    expect(saved?.zone).toBe(PERSONAL_SYNC_ZONE);
                    expect(saved?.encryptedFields['movedFrom']).toBe(pendingMove ? HOUSEHOLD_SYNC_ZONE : undefined);
                    expect(clouds.household.inventory(HOUSEHOLD_SYNC_ZONE)).not.toContain(syncId);
                    yield* prepareDevice(deviceB, SyncZoneRoleEnum.OWNER);
                    yield* pullAll(deviceB, clouds, 'fresh-owner');
                    yield* expectTitleZones(deviceB, 'accounts', [['Cash', PERSONAL_SYNC_ZONE]]);
                    expect(yield* readTitles(deviceB)).toEqual(['Tea']);
                    yield* assertStoredBalancesMatchLedger(deviceB);
                }
            })
        );

        it.effect('respects a destination deletion for an expense first uploaded after backup', () =>
            Effect.gen(function* () {
                const { account, deviceB, clouds } = yield* backupOfflineShare(true);
                const tea = yield* readSyncId(testDb, 'Tea');
                const cash = yield* firstAccountIdOf(deviceB);
                const phone = editsOf(deviceB);

                yield* phone.seed.manualExpense({ accountId: cash, amount: 2_000_000, operatedAt: OPERATED_AT, title: 'Tea' });
                yield* phone.run("UPDATE sync_outbox SET sync_id = ? WHERE record_type = 'Transaction'", tea);
                yield* phone.edit("UPDATE transactions SET sync_id = ? WHERE title = 'Tea'", tea);
                yield* uploadDevice(deviceB, clouds);
                yield* shareAndUpload(deviceB, clouds, cash);
                expect(clouds.personal.inventory(PERSONAL_SYNC_ZONE)).toContain(tea);
                expect(clouds.household.inventory(HOUSEHOLD_SYNC_ZONE)).toContain(tea);
                clouds.household.deleteZone(HOUSEHOLD_SYNC_ZONE);
                yield* restoreBothZones(clouds);
                expect(yield* readTitles(testDb)).toEqual([]);
                yield* expectTitleZones(testDb, 'accounts', []);
                const { saves } = yield* uploadDevice(testDb, clouds);

                expect(saves.filter(save => save.syncId === tea || save.syncId === account.syncId)).toEqual([]);
                expect(clouds.household.inventory(HOUSEHOLD_SYNC_ZONE).size).toBe(0);
            })
        );

        it.effect.each([PERSONAL_SYNC_ZONE, HOUSEHOLD_SYNC_ZONE] as const)(
            'retains a deleted account for a local refund merged into a synced expense in %s',
            zone =>
                Effect.gen(function* () {
                    const { clouds, phone, account } = yield* seedOwnerCash;
                    const expense = yield* phone.seed.bankPairExpense(
                        { externalId: 'rf-expense', operatedAt: OPERATED_AT },
                        { accountId: account.id, amount: 5_000_000 }
                    );

                    if (zone === HOUSEHOLD_SYNC_ZONE) {
                        yield* shareAccount(testDb, account.id);
                    }
                    yield* uploadDevice(testDb, clouds);
                    const refund = yield* phone.seed.bankPairIncome(
                        { externalId: 'rf-refund-0', operatedAt: OPERATED_AT },
                        { accountId: account.id, amount: 2_000_000 }
                    );

                    yield* phone.refresh;
                    yield* phone.mergeRefund();
                    if (zone === PERSONAL_SYNC_ZONE) {
                        yield* shareAccount(testDb, account.id);
                    } else {
                        yield* reconcileDevice(testDb);
                    }
                    yield* makePortableCopy;
                    clouds[zone].remove('Account', zone, account.syncId ?? '');
                    clouds[zone].remove('Transaction', zone, expense.syncId ?? '');
                    yield* restoreBothZones(clouds);
                    yield* expectTitleZones(testDb, 'accounts', [['Cash', PERSONAL_SYNC_ZONE]]);
                    expect(yield* readTitles(testDb)).toEqual(['INCOME rf-refund-0']);
                    yield* assertStoredBalancesMatchLedger(testDb);
                    yield* uploadDevice(testDb, clouds);
                    expect(clouds.personal.inventory(PERSONAL_SYNC_ZONE)).toContain(refund.syncId);
                    expect(clouds.household.inventory(HOUSEHOLD_SYNC_ZONE)).not.toContain(refund.syncId);
                })
        );

        it.effect('retries owner reconciliation after a transient participant lookup failure', () =>
            Effect.gen(function* () {
                const { clouds } = yield* backupOfflineShare(true);
                const { context, runUntilRetry } = startShareRestore(clouds);
                const { behavior, calls } = context.transport;

                behavior.isParticipantLookupFailing = true;
                yield* context.run(
                    Effect.gen(function* () {
                        const service = yield* runUntilRetry;

                        expect(calls.deletedZones).toEqual([]);
                        behavior.isParticipantLookupFailing = false;
                        yield* service.handleDidFetch({ scope: ICloudSyncScope.PRIVATE });
                    })
                );
                expect(context.store.holder.state.restorePhase).toBe(CloudSyncRestorePhaseEnum.NONE);
                expect(calls.deletedZones).toEqual(['household-zone']);
                yield* expectCash(testDb, PERSONAL_SYNC_ZONE, true);
            })
        );

        it.effect('respects a deleted household budget when the personal move tombstone is pending', () =>
            Effect.gen(function* () {
                const { deviceB, clouds } = yield* startHousehold(SyncZoneRoleEnum.OWNER);
                const budget = yield* seedFamilyBudget;

                yield* uploadDevice(testDb, clouds);
                yield* pullAll(deviceB, clouds, 'other-owner-device');
                for (const database of [testDb, deviceB]) {
                    const [local] = yield* database.$client.unsafe<{ readonly id: number }>('SELECT id FROM budgets');

                    yield* onShareDevice(
                        database,
                        Effect.flatMap(HouseholdShareService, service => service.shareBudget(local.id))
                    );
                }
                yield* makePortableCopy;
                yield* uploadDevice(deviceB, clouds);
                expect(clouds.household.inventory(HOUSEHOLD_SYNC_ZONE)).toContain(budget.syncId);
                clouds.household.remove('Budget', HOUSEHOLD_SYNC_ZONE, budget.syncId ?? '');
                yield* restoreBothZones(clouds);
                expect(yield* testDb.$client.unsafe('SELECT name FROM budgets')).toEqual([]);
            })
        );

        it.effect('does not republish a deleted destination when the personal move tombstone is pending', () =>
            Effect.gen(function* () {
                const { cafe, clouds } = yield* backupWithCloudMove(true);

                expect(clouds.personal.inventory(PERSONAL_SYNC_ZONE)).toContain(cafe);
                clouds.household.remove('Transaction', HOUSEHOLD_SYNC_ZONE, cafe);
                yield* restoreBothZones(clouds);
                yield* uploadDevice(testDb, clouds);
                expect(clouds.household.inventory(HOUSEHOLD_SYNC_ZONE)).not.toContain(cafe);
                expect(yield* readTitles(testDb)).toEqual(['Lunch', 'Tea']);
                yield* assertStoredBalancesMatchLedger(testDb);
            })
        );

        it.effect.each(['offline expense', 'deleted', 'no saved record', 'recreated'] as const)(
            'rechecks a fetched account deletion after inventory failure, %s',
            outcome =>
                Effect.gen(function* () {
                    const includeTea = outcome === 'offline expense';
                    const { account, clouds } = yield* backupOfflineShare(includeTea, outcome !== 'no saved record');
                    const { context, runUntilRetry } = startShareRestore(clouds);
                    const { behavior, calls } = context.transport;

                    behavior.isInventoryFailing = true;
                    yield* context.run(
                        Effect.gen(function* () {
                            const service = yield* runUntilRetry;

                            yield* service.handleFetchedChanges({
                                ...fetchedEvent(),
                                deletions: [
                                    { recordType: 'Account', recordName: account.syncId ?? '' },
                                    { recordType: 'Transaction', recordName: yield* readSyncId(testDb, 'Cafe') },
                                    { recordType: 'Transaction', recordName: yield* readSyncId(testDb, 'Lunch') }
                                ].map(record => ({ ...record, zoneName: 'Personal', ownerName: '__defaultOwner__' }))
                            });
                            expect(calls.savedBatches).toEqual([]);
                            if (outcome === 'recreated') {
                                yield* fullFetch(testDb, clouds.personal, 'recreated');
                            } else {
                                behavior.zoneInventory = [];
                            }
                            behavior.isInventoryFailing = false;
                            yield* service.handleDidFetch({ scope: ICloudSyncScope.PRIVATE });
                        })
                    );
                    expect(context.store.holder.state.restorePhase).toBe(CloudSyncRestorePhaseEnum.NONE);
                    if (outcome === 'recreated') {
                        return yield* expectCash(testDb, PERSONAL_SYNC_ZONE, false);
                    }

                    yield* expectTitleZones(testDb, 'accounts', includeTea ? [['Cash', PERSONAL_SYNC_ZONE]] : []);
                    expect(yield* readTitles(testDb)).toEqual(includeTea ? ['Tea'] : []);
                    yield* assertStoredBalancesMatchLedger(testDb);
                })
        );

        it.effect('retries both inventories for missing payments before keeping a personal copy', () =>
            Effect.gen(function* () {
                const { clouds } = yield* backupOfflineShare(true);
                const lunchSyncId = yield* readSyncId(testDb, 'Lunch');

                yield* testDb.$client.unsafe(
                    `INSERT INTO sync_record (sync_zone, sync_id, record_type, updated_at) VALUES (?, ?, 'Transaction', 1)`,
                    [HOUSEHOLD_SYNC_ZONE, yield* readSyncId(testDb, 'Tea')]
                );
                clouds.personal.remove('Transaction', PERSONAL_SYNC_ZONE, yield* readSyncId(testDb, 'Cafe'));
                clouds.personal.remove('Transaction', PERSONAL_SYNC_ZONE, lunchSyncId);
                const { context, runUntilRetry } = startShareRestore(clouds);
                const { behavior, calls } = context.transport;

                behavior.failingInventoryZone = 'household-zone';
                yield* context.run(
                    Effect.gen(function* () {
                        const service = yield* runUntilRetry;

                        expect(calls.deletedZones).toEqual([]);
                        expect(calls.savedBatches).toEqual([]);
                        expect(calls.inventoryRequests).toBe(2);
                        yield* expectTitleZones(testDb, 'accounts', [['Cash', PERSONAL_SYNC_ZONE]]);
                        expect(yield* readTitles(testDb)).toEqual(['Cafe', 'Lunch', 'Tea']);

                        behavior.failingInventoryZone = null;
                        behavior.zoneInventory = [{ recordName: lunchSyncId, recordType: 'Transaction' }];
                        yield* service.handleDidFetch({ scope: ICloudSyncScope.PRIVATE });
                        expect(context.store.holder.state.restorePhase).toBe(CloudSyncRestorePhaseEnum.NONE);
                        yield* service.handleDidFetch({ scope: ICloudSyncScope.PRIVATE });
                    })
                );
                expect(calls.inventoryRequests).toBe(4);
                expect(calls.deletedZones).toEqual(['household-zone']);
                yield* expectTitleZones(testDb, 'accounts', [['Cash', PERSONAL_SYNC_ZONE]]);
                expect(yield* readTitles(testDb)).toEqual(['Lunch', 'Tea']);
                yield* assertStoredBalancesMatchLedger(testDb);
            })
        );

        it.effect('keeps a transaction deleted elsewhere deleted after restoring an older backup', () =>
            Effect.gen(function* () {
                const { restored, cloud } = yield* setupBackup;
                const cafeSyncId = yield* readSyncId(testDb, 'Cafe');

                yield* testDb.$client.unsafe(
                    `DELETE FROM transaction_entries WHERE transaction_id = (SELECT id FROM transactions WHERE sync_id = ?)`,
                    [cafeSyncId]
                );
                yield* testDb.$client.unsafe(`DELETE FROM transactions WHERE sync_id = ?`, [cafeSyncId]);
                yield* refreshAllBalances(testDb);
                cloud.remove('Transaction', PERSONAL_SYNC_ZONE, cafeSyncId);

                expect(yield* readTitles(restored)).toEqual(['Cafe', 'Lunch']);

                const results = yield* restoreAndReconcile(restored, cloud);

                expect(results.flatMap(result => result.deleted['Transaction'] ?? [])).toEqual([cafeSyncId]);
                expect(yield* readTitles(restored)).toEqual(['Lunch']);
                expect(yield* readTitles(testDb)).toEqual(['Lunch']);
                expect(yield* readOutbox(restored)).toEqual([]);
                yield* assertStoredBalancesMatchLedger(restored);
                yield* assertStoredBalancesMatchLedger(testDb);
            })
        );

        it.effect('lets a row edited in the zone after the backup win over the restored snapshot', () =>
            Effect.gen(function* () {
                const { restored, cloud } = yield* setupBackup;

                yield* testDb.$client.unsafe(`UPDATE transactions SET title = 'Lunch edited' WHERE title = 'Lunch'`);
                yield* pushDevice(testDb, cloud);
                yield* restoreAndReconcile(restored, cloud);

                expect(yield* readTitles(restored)).toEqual(['Cafe', 'Lunch edited']);
                expect(yield* readOutbox(restored)).toEqual([]);
                yield* assertStoredBalancesMatchLedger(restored);
                yield* assertStoredBalancesMatchLedger(testDb);
            })
        );

        it.effect('does not resurrect a row that only exists in the pre-restore safety copy', () =>
            Effect.gen(function* () {
                const { preRestore, restored, cloud, account } = yield* setupBackup;
                const preRestoreSeed = new TestSeedService(preRestore);

                yield* preRestoreSeed.manualExpense({
                    accountId: account.id,
                    amount: 1_000_000,
                    operatedAt: OPERATED_AT,
                    title: 'Only in safety copy'
                });

                expect((yield* readOutboxRows(preRestore)).length).toBeGreaterThan(0);

                yield* onRestoredDevice(
                    preRestore,
                    Effect.flatMap(SyncResetRepository, repository => repository.clearSyncState())
                );

                expect(yield* readOutboxRows(preRestore)).toEqual([]);

                yield* restoreAndReconcile(restored, cloud);
                yield* pullDevice(testDb, cloud, 'device-a');

                expect(yield* readTitles(restored)).toEqual(['Cafe', 'Lunch']);
                expect(yield* readTitles(testDb)).toEqual(['Cafe', 'Lunch']);
                expect(yield* readOutbox(restored)).toEqual([]);
                yield* assertStoredBalancesMatchLedger(restored);
            })
        );

        it.effect('keeps every restored row when the zone inventory lists it, even if the fetch did not deliver it', () =>
            Effect.gen(function* () {
                const { restored, cloud } = yield* setupBackup;
                const results = yield* reconcileWithoutFetch(restored, cloud.inventory(PERSONAL_SYNC_ZONE));

                expect(results).toEqual([]);
                expect(yield* readTitles(restored)).toEqual(['Cafe', 'Lunch']);
                expect(yield* readOutbox(restored)).toEqual([]);
                yield* assertStoredBalancesMatchLedger(restored);
            })
        );

        it.effect('deletes only restored rows absent from the zone inventory', () =>
            Effect.gen(function* () {
                const { restored, cloud } = yield* setupBackup;
                const lunchSyncId = yield* readSyncId(testDb, 'Lunch');
                const inventory = new Set([...cloud.inventory(PERSONAL_SYNC_ZONE)].filter(recordName => recordName !== lunchSyncId));
                const results = yield* reconcileWithoutFetch(restored, inventory);

                expect(results.flatMap(result => result.deleted['Transaction'] ?? [])).toEqual([lunchSyncId]);
                expect(yield* readTitles(restored)).toEqual(['Cafe']);
                yield* assertStoredBalancesMatchLedger(restored);
            })
        );

        it.effect('drops the marker of a deleted record without deleting anything', () =>
            Effect.gen(function* () {
                const { restored, cloud } = yield* setupBackup;

                yield* restored.$client.unsafe(
                    `INSERT INTO sync_record (sync_zone, sync_id, record_type) VALUES ('personal', 'gone', 'Deleted')`
                );
                const results = yield* reconcileWithoutFetch(restored, cloud.inventory(PERSONAL_SYNC_ZONE));

                expect(results).toEqual([]);
                expect(yield* restored.$client.unsafe(`SELECT 1 FROM sync_record WHERE record_type = 'Deleted'`)).toEqual([]);
            })
        );

        it.effect('uploads only rows the zone never held and keeps rows the zone holds out of the outbox', () =>
            Effect.gen(function* () {
                const { restored, cloud, account } = yield* setupBackup;
                const restoredSeed = new TestSeedService(restored);

                const restoredAccount = yield* restored.$client
                    .unsafe<{ readonly id: number }>(`SELECT id FROM accounts WHERE sync_id = ?`, [account.syncId ?? ''])
                    .pipe(Effect.map(([row]) => row));

                yield* restoredSeed.manualExpense({
                    accountId: restoredAccount.id,
                    amount: 2_000_000,
                    operatedAt: OPERATED_AT,
                    title: 'Created after restore'
                });
                yield* restored.$client.unsafe(`DELETE FROM sync_outbox`);
                yield* refreshAllBalances(restored);
                yield* restoreAndReconcile(restored, cloud);

                const outbox = yield* readOutbox(restored);
                const localOnlySyncId = yield* readSyncId(restored, 'Created after restore');

                expect(outbox.filter(({ recordType }) => recordType === 'Transaction').map(({ syncId }) => syncId)).toEqual([
                    localOnlySyncId
                ]);
                expect(outbox.some(({ recordType }) => recordType === 'Account')).toBe(false);
                expect(yield* readTitles(restored)).toEqual(['Cafe', 'Created after restore', 'Lunch']);
                yield* assertStoredBalancesMatchLedger(restored);
            })
        );
    });
});
