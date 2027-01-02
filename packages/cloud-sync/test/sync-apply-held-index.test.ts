import { makeTestDbLayer } from '@budgie-at/test-kit';
import {
    PERSONAL_SYNC_ZONE,
    SyncApplyStateRepository,
    SyncRecordRepository,
    SyncRecordTypeEnum,
    TransactionTypeEnum
} from '@budgie/contracts';
import { expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { SyncApplyRepository } from '../src/apply/repository/sync-apply.repository';
import { SyncLeavingAccountRepository } from '../src/apply/repository/sync-leaving-account.repository';
import { SyncPendingRepository } from '../src/apply/repository/sync-pending.repository';
import { SyncAccountBalanceRefresher } from '../src/apply/service/sync-account-balance-refresher.service';
import { SyncApplyPassService } from '../src/apply/service/sync-apply-pass.service';
import { SyncApplyUnitService } from '../src/apply/service/sync-apply-unit.service';
import { SyncApplyService } from '../src/apply/service/sync-apply.service';
import { SyncChildApplyService } from '../src/apply/service/sync-child-apply.service';
import { SyncDerivedMatcherService } from '../src/apply/service/sync-derived-matcher.service';
import { SyncEntryApplyService } from '../src/apply/service/sync-entry-apply.service';
import { SyncEntryEditService } from '../src/apply/service/sync-entry-edit.service';
import { SyncMergeService } from '../src/apply/service/sync-merge.service';
import { SyncZoneMoveService } from '../src/apply/service/sync-zone-move.service';
import { SYNC_RECORD_SCHEMA_VERSION } from '../src/mapping/constant/sync-record-schema-version.constant';
import { SyncReferenceKindEnum } from '../src/mapping/enum/sync-reference-kind.enum';
import { SyncOutboxRepository } from '../src/outbox/repository/sync-outbox.repository';

import type { SyncApplyUnitInterface } from '../src/apply/interface/sync-apply-unit.interface';
import type { SyncIncomingRecordInterface } from '../src/apply/interface/sync-incoming-record.interface';
import type { SyncUnitOutcomeInterface } from '../src/apply/interface/sync-unit-outcome.interface';
import type { SyncPendingCreateEntityInterface } from '@budgie/contracts';

const DONE_OUTCOME: SyncUnitOutcomeInterface = {
    missing: null,
    isLocalKept: false,
    isWritten: true,
    touchedRows: [],
    accountIds: [],
    keptColumns: null,
    leftMergeIds: [],
    localId: null,
    isLeft: false
};

const makeCategoryRecord = (recordName: string, zone = PERSONAL_SYNC_ZONE, parentSyncId?: string): SyncIncomingRecordInterface => ({
    systemFields: null,
    record: {
        recordType: SyncRecordTypeEnum.CATEGORY,
        recordName,
        zone,
        schemaVersion: SYNC_RECORD_SCHEMA_VERSION,
        encryptedFields: {
            icon: 'Tag',
            title: recordName,
            ...(parentSyncId !== undefined && { parentSyncId })
        }
    }
});

const makeTransactionHomeRecord = (recordName: string, linkId: string, legCount: number): SyncIncomingRecordInterface => ({
    systemFields: null,
    record: {
        recordType: SyncRecordTypeEnum.TRANSACTION,
        recordName,
        zone: PERSONAL_SYNC_ZONE,
        schemaVersion: SYNC_RECORD_SCHEMA_VERSION,
        encryptedFields: {
            type: TransactionTypeEnum.TRANSFER,
            title: recordName,
            exchangeRate: 1,
            linkId,
            legCount
        }
    }
});

const makeTransactionLegPayload = (recordName: string, linkId: string, zone = 'Household'): string =>
    JSON.stringify({
        recordType: SyncRecordTypeEnum.TRANSACTION_LEG,
        recordName,
        zone,
        schemaVersion: SYNC_RECORD_SCHEMA_VERSION,
        encryptedFields: {
            type: TransactionTypeEnum.TRANSFER,
            linkId
        }
    });

interface PendingRowStub {
    readonly id: number;
    readonly syncZone: string;
    readonly syncId: string;
    readonly recordType: string;
    readonly missingRecordType: string;
    readonly missingSyncId: string;
    readonly systemFields: string | null;
    readonly payload: string;
    readonly createdAt: Date;
}

interface HarnessOptions {
    readonly applyUnit: (unit: SyncApplyUnitInterface) => SyncUnitOutcomeInterface;
    readonly waitingFor?: (missingSyncIds: readonly string[]) => PendingRowStub[];
    readonly familyRecords?: (linkId: string) => readonly {
        readonly syncZone: string;
        readonly syncId: string;
        readonly recordType: string;
        readonly payload: string | null;
        readonly systemFields: string | null;
        readonly isPending: number;
    }[];
}

const makeApplyHarness = (options: HarnessOptions) => {
    const appliedAttempts: string[] = [];
    const addedPending: SyncPendingCreateEntityInterface[] = [];

    const dbLayer = makeTestDbLayer(null);
    const applyRepoLayer = Layer.mock(SyncApplyRepository, {
        savepoint: Effect.succeed([]),
        releaseSavepoint: Effect.succeed([]),
        rollbackSavepoint: Effect.succeed([]),
        findFamilyRecords: linkId => Effect.succeed(options.familyRecords?.(linkId) ?? []),
        findTransactionsOfEntries: () => Effect.succeed([])
    });
    const pendingRepoLayer = Layer.mock(SyncPendingRepository, {
        findPausedZones: () => Effect.succeed([]),
        findPendingByKeys: () => Effect.succeed([]),
        findPendingWaitingFor: missingSyncIds => Effect.succeed(options.waitingFor?.(missingSyncIds) ?? []),
        addPending: input =>
            Effect.sync(() => {
                addedPending.push(input);
            }),
        removePending: () => Effect.void,
        removePendingBatch: () => Effect.void,
        removeAppliedPending: () => Effect.void,
        findLastPendingId: Effect.succeed(0),
        countPending: Effect.sync(() => addedPending.length)
    });
    const applyStateLayer = Layer.mock(SyncApplyStateRepository, {
        withoutTriggers: <A, E, R>(effect: Effect.Effect<A, E, R>) => effect
    });
    const outboxLayer = Layer.mock(SyncOutboxRepository, { removeSavesOfLeftovers: Effect.succeed([]) });
    const recordRepoLayer = Layer.mock(SyncRecordRepository, {
        findByKeys: () => Effect.succeed([]),
        upsert: () => Effect.void,
        bulkUpsert: () => Effect.void
    });
    const balanceRefresherLayer = Layer.mock(SyncAccountBalanceRefresher, {
        refresh: () => Effect.void
    });
    const derivedMatcherLayer = Layer.mock(SyncDerivedMatcherService, {
        mergeRecurringSeries: () => Effect.succeed([])
    });
    const zoneMoveLayer = Layer.mock(SyncZoneMoveService, {
        redirectMovedUnit: unit => Effect.succeed(unit)
    });
    const unitServiceLayer = Layer.mock(SyncApplyUnitService, {
        applyUnit: unit =>
            Effect.sync(() => {
                appliedAttempts.push(`${unit.decoded.zone}|${unit.decoded.recordName}`);

                return options.applyUnit(unit);
            })
    });

    const passLayer = Layer.effect(SyncApplyPassService, SyncApplyPassService.make).pipe(
        Layer.provide([
            applyRepoLayer,
            pendingRepoLayer,
            Layer.mock(SyncLeavingAccountRepository, {}),
            outboxLayer,
            recordRepoLayer,
            unitServiceLayer,
            zoneMoveLayer
        ])
    );
    const layer = Layer.effect(SyncApplyService, SyncApplyService.make).pipe(
        Layer.provide(
            Layer.mergeAll(
                applyRepoLayer,
                pendingRepoLayer,
                applyStateLayer,
                outboxLayer,
                recordRepoLayer,
                balanceRefresherLayer,
                derivedMatcherLayer,
                passLayer,
                Layer.mock(SyncChildApplyService, {}),
                Layer.mock(SyncEntryApplyService, { findMergeName: () => null, isSharedTransfer: () => false }),
                Layer.mock(SyncEntryEditService, {}),
                Layer.mock(SyncMergeService, {
                    isGenerated: () => false,
                    endMerges: () => Effect.succeed([]),
                    settle: () => Effect.succeed([])
                })
            )
        ),
        Layer.provideMerge(dbLayer)
    );

    return { appliedAttempts, addedPending, layer };
};

it.effect('does not re-evaluate unrelated held items when an independent unit progresses', () => {
    const appliedKeys = new Set<string>();
    const harness = makeApplyHarness({
        applyUnit: unit => {
            if (unit.decoded.recordName.startsWith('unrelated-')) {
                return {
                    ...DONE_OUTCOME,
                    isWritten: false,
                    missing: {
                        column: 'parentId',
                        tableName: 'categories',
                        kind: SyncReferenceKindEnum.SYNC_ID,
                        key: 'missing-parent'
                    }
                };
            }

            if (unit.decoded.recordName === 'child-cat' && !appliedKeys.has('parent-cat')) {
                return {
                    ...DONE_OUTCOME,
                    isWritten: false,
                    missing: {
                        column: 'parentId',
                        tableName: 'categories',
                        kind: SyncReferenceKindEnum.SYNC_ID,
                        key: 'parent-cat'
                    }
                };
            }

            appliedKeys.add(unit.decoded.recordName);

            return DONE_OUTCOME;
        }
    });

    return Effect.gen(function* () {
        const service = yield* SyncApplyService;
        const result = yield* service.apply({
            records: [
                makeCategoryRecord('unrelated-1', PERSONAL_SYNC_ZONE, 'missing-parent'),
                makeCategoryRecord('unrelated-2', PERSONAL_SYNC_ZONE, 'missing-parent'),
                makeCategoryRecord('unrelated-3', PERSONAL_SYNC_ZONE, 'missing-parent'),
                makeCategoryRecord('child-cat', PERSONAL_SYNC_ZONE, 'parent-cat'),
                makeCategoryRecord('parent-cat')
            ],
            deletions: []
        });

        expect(result.heldBack).toBe(3);
        expect(harness.appliedAttempts).toEqual([
            `${PERSONAL_SYNC_ZONE}|unrelated-1`,
            `${PERSONAL_SYNC_ZONE}|unrelated-2`,
            `${PERSONAL_SYNC_ZONE}|unrelated-3`,
            `${PERSONAL_SYNC_ZONE}|child-cat`,
            `${PERSONAL_SYNC_ZONE}|parent-cat`,
            `${PERSONAL_SYNC_ZONE}|child-cat`
        ]);
        expect(harness.addedPending.map(({ syncId }) => syncId)).toEqual(['unrelated-1', 'unrelated-2', 'unrelated-3']);
    }).pipe(Effect.provide(harness.layer));
});

it.effect('re-checks NATURAL_KEY held items when another unit progresses', () => {
    let isResolved = false;
    const harness = makeApplyHarness({
        applyUnit: unit => {
            if (unit.decoded.recordName === 'nat-item' && !isResolved) {
                return {
                    ...DONE_OUTCOME,
                    isWritten: false,
                    missing: {
                        column: 'instrumentId',
                        tableName: 'instruments',
                        kind: SyncReferenceKindEnum.NATURAL_KEY,
                        key: 'EUR'
                    }
                };
            }

            if (unit.decoded.recordName === 'provider-item') {
                isResolved = true;
            }

            return DONE_OUTCOME;
        }
    });

    return Effect.gen(function* () {
        const service = yield* SyncApplyService;
        const result = yield* service.apply({
            records: [makeCategoryRecord('nat-item'), makeCategoryRecord('provider-item')],
            deletions: []
        });

        expect(result.heldBack).toBe(0);
        expect(harness.appliedAttempts).toEqual([
            `${PERSONAL_SYNC_ZONE}|nat-item`,
            `${PERSONAL_SYNC_ZONE}|provider-item`,
            `${PERSONAL_SYNC_ZONE}|nat-item`
        ]);
    }).pipe(Effect.provide(harness.layer));
});

it.effect('wakes held split home transaction when its leg enters queue from waiting via linkId index', () => {
    const legPayload = makeTransactionLegPayload('link-1', 'link-1');
    const appliedLegs = new Set<string>();
    const harness = makeApplyHarness({
        waitingFor: missingSyncIds =>
            missingSyncIds.includes('acc-1')
                ? [
                      {
                          id: 1,
                          syncZone: 'Household',
                          syncId: 'link-1',
                          recordType: SyncRecordTypeEnum.TRANSACTION_LEG,
                          missingRecordType: 'accounts',
                          missingSyncId: 'acc-1',
                          systemFields: null,
                          payload: legPayload,
                          createdAt: new Date(0)
                      }
                  ]
                : [],
        familyRecords: linkId =>
            linkId === 'link-1' && appliedLegs.has('link-1')
                ? [
                      {
                          syncZone: 'Household',
                          syncId: 'link-1',
                          recordType: SyncRecordTypeEnum.TRANSACTION_LEG,
                          payload: legPayload,
                          systemFields: null,
                          isPending: 1
                      }
                  ]
                : [],
        applyUnit: unit => {
            if (unit.decoded.recordName === 'acc-1') {
                appliedLegs.add('link-1');
            }

            return DONE_OUTCOME;
        }
    });

    return Effect.gen(function* () {
        const service = yield* SyncApplyService;
        const result = yield* service.apply({
            records: [makeTransactionHomeRecord('home-1', 'link-1', 1), makeCategoryRecord('acc-1')],
            deletions: []
        });

        expect(result.heldBack).toBe(0);
        expect(harness.addedPending).toEqual([]);
        expect(harness.appliedAttempts).toContain(`${PERSONAL_SYNC_ZONE}|home-1`);
    }).pipe(Effect.provide(harness.layer));
});

it.effect('wakes held moved record when the target zone record with the same recordName arrives', () => {
    let isTargetApplied = false;
    const harness = makeApplyHarness({
        applyUnit: unit => {
            if (unit.decoded.zone === PERSONAL_SYNC_ZONE && unit.decoded.recordName === 'moved-cat' && !isTargetApplied) {
                return {
                    ...DONE_OUTCOME,
                    isWritten: false,
                    missing: {
                        column: 'parentId',
                        tableName: 'categories',
                        kind: SyncReferenceKindEnum.SYNC_ID,
                        key: 'unrelated-missing'
                    }
                };
            }

            if (unit.decoded.zone === 'Household' && unit.decoded.recordName === 'moved-cat') {
                isTargetApplied = true;
            }

            return DONE_OUTCOME;
        }
    });

    return Effect.gen(function* () {
        const service = yield* SyncApplyService;
        const result = yield* service.apply({
            records: [makeCategoryRecord('moved-cat', PERSONAL_SYNC_ZONE), makeCategoryRecord('moved-cat', 'Household')],
            deletions: []
        });

        expect(result.heldBack).toBe(0);
        expect(harness.appliedAttempts).toEqual([
            `${PERSONAL_SYNC_ZONE}|moved-cat`,
            'Household|moved-cat',
            `${PERSONAL_SYNC_ZONE}|moved-cat`
        ]);
    }).pipe(Effect.provide(harness.layer));
});
