import {
    YIELD_TO_UI,
    Db,
    CategoryEntityTable,
    TagEntityTable,
    HOUSEHOLD_SYNC_ZONE,
    PERSONAL_SYNC_ZONE,
    SyncOutboxOperationEnum,
    SyncRecordTypeEnum,
    SyncApplyStateRepository,
    SyncZoneRegistryRepository,
    TransactionYieldRepository,
    deriveSyncId,
    generateSyncId
} from '@budgie/contracts';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { isDefined, isEmptyArray, isNotEmptyArray, isPositiveNumber } from '@rnw-community/shared';

import { SyncOutboxRepository } from '../../outbox/repository/sync-outbox.repository';
import { HouseholdShareStateEnum } from '../enum/household-share-state.enum';
import { HouseholdShareRepository } from '../repository/household-share.repository';
import { HouseholdTakenTransactionRepository } from '../repository/household-taken-transaction.repository';

import type { SyncOutboxTransactionRowType } from '../../outbox/type/sync-outbox-transaction-row.type';
import type { HouseholdShareEverythingStateInterface } from '../interface/household-share-everything-state.interface';
import type { HouseholdShareStatusInterface } from '../interface/household-share-status.interface';
import type { DbError } from '@budgie/contracts';

const ALIGNMENT_BATCH_SIZE = 100;
const TAKEN_TRANSACTION_NAMESPACE = '63223f2a-9706-4646-8d17-4edc649fbb8b';
const BUDGET_CHILD_TABLES = ['budget_category_limits', 'budget_sinking_funds', 'budget_limit_changes'] as const;

type LabeledTableType = 'categories' | 'tags';
type LabeledMemoType = Map<string, number>;

const buildLabelKey = (tableName: LabeledTableType, zone: string, id: number) => `${tableName}|${zone}|${id}`;

export class HouseholdShareService extends Context.Service<HouseholdShareService>()('@budgie/cloud-sync/HouseholdShareService', {
    make: Effect.gen(function* () {
        const repository = yield* HouseholdShareRepository;
        const takenTransactionRepository = yield* HouseholdTakenTransactionRepository;
        const outboxRepository = yield* SyncOutboxRepository;
        const { enqueueSave, enqueueMove } = outboxRepository;
        const applyStateRepository = yield* SyncApplyStateRepository;
        const zoneRegistryRepository = yield* SyncZoneRegistryRepository;
        const transactionYieldRepository = yield* TransactionYieldRepository;

        const isAvailable = zoneRegistryRepository.findByLabel(HOUSEHOLD_SYNC_ZONE).pipe(Effect.map(isDefined));

        const requireHousehold = Effect.fnUntraced(function* () {
            if (!(yield* isAvailable)) {
                return yield* Effect.die(new Error('No household exists on this device'));
            }
        });

        const ensureLabeled: (
            tableName: LabeledTableType,
            id: number,
            zone: string,
            memo: LabeledMemoType
        ) => Effect.Effect<number, DbError, Db> = Effect.fnUntraced(function* (tableName, id, zone, memo) {
            const memoKey = buildLabelKey(tableName, zone, id);
            const cached = memo.get(memoKey);

            if (isDefined(cached)) {
                return cached;
            }

            const source = yield* repository.findLabeledRow(tableName, id);

            if (!isDefined(source) || source.syncZone === zone) {
                memo.set(memoKey, id);

                return id;
            }

            const isSeed = tableName === 'categories' && source.isDefault === 1;
            const existingId = isSeed
                ? yield* repository.findIdByIdentity(tableName, zone, source.syncId)
                : yield* repository.findIdByTitle(tableName, zone, source.title);

            if (isDefined(existingId)) {
                memo.set(memoKey, existingId);

                return existingId;
            }

            const syncId = isSeed ? source.syncId : generateSyncId();
            const clonedId = yield* repository.cloneRow(tableName === 'categories' ? CategoryEntityTable : TagEntityTable, tableName, id, {
                sync_zone: zone,
                sync_id: syncId
            });

            memo.set(memoKey, clonedId);

            if (tableName === 'categories') {
                if (isSeed) {
                    yield* repository.copyCategoryTranslations(id, clonedId);
                }

                if (isDefined(source.parentId)) {
                    const parentId = yield* ensureLabeled('categories', source.parentId, zone, memo);

                    yield* repository.setCategoryParent(clonedId, parentId);
                }
            }

            yield* enqueueSave(tableName === 'categories' ? SyncRecordTypeEnum.CATEGORY : SyncRecordTypeEnum.TAG, zone, syncId, []);

            return clonedId;
        });

        const moveIntegrations = Effect.fnUntraced(function* (
            integrationIds: readonly (number | null)[],
            movedAccountIds: readonly number[],
            from: string,
            to: string
        ) {
            for (const integrationId of new Set(integrationIds.filter(isDefined))) {
                const integration = yield* repository.findIntegration(integrationId);
                const otherAccountCount =
                    to === HOUSEHOLD_SYNC_ZONE
                        ? 0
                        : yield* repository.countOtherAccountsOnIntegration(integrationId, movedAccountIds, from);
                const hasRemainingAccounts = otherAccountCount > 0;

                if (isDefined(integration) && integration.syncZone === from && !hasRemainingAccounts) {
                    yield* repository.setZone('bank_integrations', [integration.id], to);
                    yield* enqueueMove(SyncRecordTypeEnum.BANK_INTEGRATION, integration.syncId, from, to);
                }
            }
        });

        const moveDebtEvents = Effect.fnUntraced(function* (accountIds: readonly number[], from: string, to: string) {
            const events = yield* repository.findDebtEventsOnAccounts(accountIds, from);

            yield* repository.setZone(
                'debt_events',
                events.map(({ id }) => id),
                to
            );
            yield* Effect.forEach(events, event => enqueueMove(SyncRecordTypeEnum.DEBT_EVENT, event.syncId, from, to), { discard: true });
        });

        const moveRules = Effect.fnUntraced(function* (accountIds: readonly number[], from: string, to: string, memo: LabeledMemoType) {
            for (const rule of yield* repository.findRulesOnAccounts(accountIds, from)) {
                for (const action of yield* repository.findRuleActionReferences(rule.id)) {
                    const categoryId = isDefined(action.categoryId)
                        ? yield* ensureLabeled('categories', action.categoryId, to, memo)
                        : null;
                    const tagId = isDefined(action.tagId) ? yield* ensureLabeled('tags', action.tagId, to, memo) : null;

                    yield* repository.setRuleActionReferences(action.id, categoryId, tagId);
                }

                yield* repository.setZone('rules', [rule.id], to);
                yield* repository.setChildZone('rule_conditions', 'rule_id', [rule.id], to);
                yield* repository.setChildZone('rule_actions', 'rule_id', [rule.id], to);
                yield* enqueueMove(SyncRecordTypeEnum.RULE, rule.syncId, from, to);
            }
        });

        const alignBatch = Effect.fnUntraced(function* (transactionIds: readonly number[], memo: LabeledMemoType) {
            const entries = yield* repository.findAlignmentEntries(transactionIds);
            const tags = yield* repository.findAlignmentTags(transactionIds);
            const mergedSources = yield* repository.findMergedSources(transactionIds);
            const misalignedGroupTransactionIds = new Set(
                (yield* repository.findTransactionsWithMisalignedRejectedGroups(transactionIds)).map(({ id }) => id)
            );
            const entryZones = new Map<number, string>();
            const entryCategories = new Map<number, number>();
            const tagRows: (readonly [rowId: number, tagId: number, zone: string])[] = [];
            const homes = new Map<number, string>();
            const outboxRows: SyncOutboxTransactionRowType[] = [];

            const enqueueCollected = Effect.suspend(() => outboxRepository.enqueueTransactions(outboxRows.splice(0)));
            const ensureAligned = (tableName: LabeledTableType, id: number, zone: string) => {
                const alignedId = memo.get(buildLabelKey(tableName, zone, id));

                return isDefined(alignedId)
                    ? Effect.succeed(alignedId)
                    : enqueueCollected.pipe(Effect.andThen(ensureLabeled(tableName, id, zone, memo)));
            };

            for (const transactionId of transactionIds) {
                const transactionEntries = entries.filter(entry => entry.transactionId === transactionId);
                const [first] = transactionEntries;

                if (isDefined(first)) {
                    const transactionTags = tags.filter(tag => tag.transactionId === transactionId);
                    const oldHome = first.transactionZone;
                    const newHome =
                        transactionEntries.find(({ accountZone }) => accountZone === PERSONAL_SYNC_ZONE)?.accountZone ?? first.accountZone;
                    const misplacedEntries = transactionEntries.filter(entry => entry.entryZone !== entry.accountZone);
                    const recategorized = transactionEntries.filter(
                        entry => isDefined(entry.categoryId) && isDefined(entry.categoryZone) && entry.categoryZone !== entry.accountZone
                    );
                    const retagged = transactionTags.filter(tag => tag.tagZone !== newHome);
                    const isRejectedGroupMisaligned = misalignedGroupTransactionIds.has(transactionId);

                    misplacedEntries.forEach(entry => entryZones.set(entry.entryId, entry.accountZone));

                    for (const entry of recategorized) {
                        if (isDefined(entry.categoryId)) {
                            const categoryId = yield* ensureAligned('categories', entry.categoryId, entry.accountZone);

                            entryCategories.set(entry.entryId, categoryId);
                        }
                    }

                    const alignedTagRows = yield* Effect.forEach(retagged, tag =>
                        ensureAligned('tags', tag.tagId, newHome).pipe(Effect.map(tagId => [tag.rowId, tagId, newHome] as const))
                    );
                    const tagIds = new Set([...transactionTags.map(({ tagId }) => tagId), ...alignedTagRows.map(([, tagId]) => tagId)]);

                    if (tagIds.size === transactionTags.length + alignedTagRows.length) {
                        tagRows.push(...alignedTagRows);
                    } else {
                        const primaryTag = transactionTags.find(({ isPrimary }) => isPositiveNumber(isPrimary));
                        const primaryTagId = isDefined(primaryTag) ? yield* ensureAligned('tags', primaryTag.tagId, newHome) : null;

                        yield* repository.mergeTransactionTags(transactionId, alignedTagRows, primaryTagId);
                    }

                    const isEntryChanged = isNotEmptyArray(misplacedEntries) || isNotEmptyArray(recategorized) || isNotEmptyArray(retagged);

                    if (oldHome !== newHome || isRejectedGroupMisaligned || transactionTags.some(tag => tag.rowZone !== newHome)) {
                        homes.set(transactionId, newHome);
                    }

                    if (oldHome !== newHome) {
                        outboxRows.push(
                            { syncZone: newHome, syncId: first.transactionSyncId, movedFrom: oldHome },
                            ...mergedSources.filter(({ mergeId }) => mergeId === transactionId)
                        );
                    } else if (isEntryChanged || isRejectedGroupMisaligned) {
                        outboxRows.push({
                            syncZone: newHome,
                            syncId: first.transactionSyncId,
                            changedColumns: [
                                ...(isEntryChanged ? ['transaction_entries'] : []),
                                ...(isNotEmptyArray(retagged) ? ['transaction_tags'] : []),
                                ...(isRejectedGroupMisaligned ? ['transaction_rejected_groups'] : [])
                            ]
                        });
                    }
                }
            }

            yield* repository.setEntryZones(entryZones);
            yield* repository.setEntryCategories(entryCategories);
            yield* repository.setTransactionTags(tagRows);
            yield* repository.setTransactionZones(homes);
            yield* enqueueCollected;

            for (const transaction of yield* repository.findTransactionsWithMisalignedRejectedGroups(transactionIds)) {
                yield* repository.setTransactionZones(new Map([[transaction.id, transaction.syncZone]]));
                yield* outboxRepository.enqueueTransactions([{ ...transaction, changedColumns: ['transaction_rejected_groups'] }]);
            }
        });

        const renameTakenTransactions = Effect.fnUntraced(function* () {
            const replacedIds = new Set<number>();

            for (const { id, syncId, accountSyncId } of yield* takenTransactionRepository.findTaken) {
                const newSyncId = deriveSyncId(TAKEN_TRANSACTION_NAMESPACE, `${accountSyncId}:${syncId}`);
                const arrivedId = yield* repository.findIdByIdentity('transactions', HOUSEHOLD_SYNC_ZONE, newSyncId);

                if (isDefined(arrivedId)) {
                    replacedIds.add(id);
                } else {
                    yield* takenTransactionRepository.rename(id, syncId, newSyncId);
                    yield* outboxRepository.enqueue({
                        recordType: SyncRecordTypeEnum.TRANSACTION,
                        syncZone: PERSONAL_SYNC_ZONE,
                        syncId,
                        operation: SyncOutboxOperationEnum.DELETE,
                        changedColumns: '[]'
                    });

                    for (const reference of yield* takenTransactionRepository.findReferences(id, newSyncId)) {
                        yield* enqueueSave(reference.recordType, reference.syncZone, reference.syncId, [reference.columnName]);
                    }
                }
            }

            return replacedIds;
        });

        const alignTransactionIds = Effect.fnUntraced(function* (misalignedIds: readonly number[], memo: LabeledMemoType) {
            const replacedIds = yield* applyStateRepository.withoutTriggers(renameTakenTransactions());
            const transactionIds = misalignedIds.filter(id => !replacedIds.has(id));

            for (let offset = 0; offset < transactionIds.length; offset += ALIGNMENT_BATCH_SIZE) {
                yield* applyStateRepository.withoutTriggers(alignBatch(transactionIds.slice(offset, offset + ALIGNMENT_BATCH_SIZE), memo));
                yield* YIELD_TO_UI;
            }
        });

        const moveAccountRows = Effect.fn('HouseholdShareService.moveAccountRows')(function* (
            family: readonly number[],
            from: string,
            to: string,
            ownedIds: ReadonlySet<number> | null
        ) {
            const accounts = (yield* repository.findAccounts(family)).filter(
                account => account.syncZone === from && (!isDefined(ownedIds) || ownedIds.has(account.id))
            );
            const accountIds = accounts.map(({ id }) => id);
            const memo: LabeledMemoType = new Map();

            if (isEmptyArray(accounts)) {
                return null;
            }

            yield* applyStateRepository.withoutTriggers(
                Effect.gen(function* () {
                    yield* repository.setZone('accounts', accountIds, to);
                    yield* repository.setChildZone('account_external_ids', 'account_id', accountIds, to);
                    yield* Effect.forEach(accounts, account => enqueueMove(SyncRecordTypeEnum.ACCOUNT, account.syncId, from, to), {
                        discard: true
                    });
                    yield* moveIntegrations(
                        accounts.map(account => account.integrationId),
                        accountIds,
                        from,
                        to
                    );
                    yield* moveDebtEvents(accountIds, from, to);
                    yield* moveRules(accountIds, from, to, memo);
                })
            );

            return { accountIds, memo };
        });

        const alignMovedAccounts = Effect.fnUntraced(function* (moved: Effect.Success<ReturnType<typeof moveAccountRows>>) {
            if (!isDefined(moved)) {
                return;
            }

            const { accountIds, memo } = moved;
            const transactionIds = yield* repository.findTransactionIdsOnAccounts(accountIds);

            yield* alignTransactionIds(transactionIds, memo);
            yield* transactionYieldRepository.clearCrossZoneSources.pipe(Effect.when(repository.hasCrossZoneYieldSources));
        });

        const moveSeries = Effect.fnUntraced(function* (seriesId: number, from: string, to: string, memo: LabeledMemoType) {
            const series = yield* repository.findRecurringSeries(seriesId);

            if (isDefined(series) && series.syncZone === from) {
                if (isDefined(series.categoryId)) {
                    const categoryId = yield* ensureLabeled('categories', series.categoryId, to, memo);

                    yield* repository.setLabel('recurring_series', 'category_id', series.id, categoryId);
                }

                yield* repository.setZone('recurring_series', [series.id], to);
                yield* enqueueMove(SyncRecordTypeEnum.RECURRING_SERIES, series.syncId, from, to);
            }
        });

        const moveBudget = Effect.fn('HouseholdShareService.moveBudget')(function* (
            budgetId: number,
            from: string,
            to: string,
            ownedIds: ReadonlySet<number> | null
        ) {
            const budget = yield* repository.findBudget(budgetId);

            if (!isDefined(budget) || budget.syncZone !== from || (isDefined(ownedIds) && !ownedIds.has(budgetId))) {
                return;
            }

            const memo: LabeledMemoType = new Map();

            yield* applyStateRepository.withoutTriggers(
                Effect.gen(function* () {
                    if (isDefined(budget.tagId)) {
                        const tagId = yield* ensureLabeled('tags', budget.tagId, to, memo);

                        yield* repository.setLabel('budgets', 'tag_id', budget.id, tagId);
                    }

                    for (const reference of yield* repository.findBudgetCategoryReferences(budget.id)) {
                        if (isDefined(reference.categoryId)) {
                            const categoryId = yield* ensureLabeled('categories', reference.categoryId, to, memo);

                            yield* repository.setLabel(reference.tableName, 'category_id', reference.id, categoryId);
                        }

                        if (isDefined(reference.seriesId)) {
                            yield* moveSeries(reference.seriesId, from, to, memo);
                        }
                    }

                    yield* repository.setZone('budgets', [budget.id], to);

                    for (const childTable of BUDGET_CHILD_TABLES) {
                        yield* repository.setChildZone(childTable, 'budget_id', [budget.id], to);
                    }

                    yield* enqueueMove(SyncRecordTypeEnum.BUDGET, budget.syncId, from, to);
                })
            );
        });

        const findSharedAccountIds = repository.findAccountIdsSharedByThisUser(HOUSEHOLD_SYNC_ZONE);
        const findSharedBudgetIds = repository.findBudgetIdsSharedByThisUser(HOUSEHOLD_SYNC_ZONE);

        const alignLabels = Effect.fnUntraced(function* () {
            const memo: LabeledMemoType = new Map();

            for (const { seriesId, removedFundId } of yield* repository.findNewPersonalSeries) {
                yield* applyStateRepository.withoutTriggers(
                    isDefined(removedFundId)
                        ? repository.removeRow('budget_sinking_funds', removedFundId)
                        : moveSeries(seriesId, PERSONAL_SYNC_ZONE, HOUSEHOLD_SYNC_ZONE, memo)
                );
            }

            for (const tableName of ['categories', 'tags'] as const) {
                for (const { referencingTable, column, id, labelId, isUsed } of yield* repository.findNewPersonalLabels(tableName)) {
                    yield* applyStateRepository.withoutTriggers(
                        isUsed === 0
                            ? repository.removeRow(referencingTable, id)
                            : Effect.flatMap(ensureLabeled(tableName, labelId, HOUSEHOLD_SYNC_ZONE, memo), householdLabelId =>
                                  repository.setLabel(referencingTable, column, id, householdLabelId)
                              )
                    );
                }
            }
        });

        const alignIntegrations = Effect.fnUntraced(function* () {
            for (const { id, syncZone } of yield* repository.findMisalignedIntegrations) {
                const otherZone = syncZone === HOUSEHOLD_SYNC_ZONE ? PERSONAL_SYNC_ZONE : HOUSEHOLD_SYNC_ZONE;

                yield* applyStateRepository.withoutTriggers(
                    Effect.andThen(repository.replaceIntegrationCopy(id), moveIntegrations([id], [], syncZone, otherZone))
                );
            }
        });

        const alignZones = Effect.fn('HouseholdShareService.alignZones')(function* () {
            const transactionIds = yield* repository.findMisalignedTransactionIds;

            if (isNotEmptyArray(transactionIds)) {
                yield* alignTransactionIds(transactionIds, new Map());
            }

            yield* alignLabels();
            yield* alignIntegrations();
            yield* transactionYieldRepository.clearCrossZoneSources.pipe(Effect.when(repository.hasCrossZoneYieldSources));
        });

        const applyShareEverything = Effect.fn('HouseholdShareService.applyShareEverything')(function* () {
            const isSharingEverything = yield* repository.findShareEverything;
            const isHouseholdAvailable = yield* isAvailable;

            if (isSharingEverything && isHouseholdAvailable) {
                const personalAccountIds = yield* repository.findPersonalAccountIds;

                yield* moveAccountRows(personalAccountIds, PERSONAL_SYNC_ZONE, HOUSEHOLD_SYNC_ZONE, null).pipe(
                    Effect.flatMap(alignMovedAccounts)
                );
            }
        });

        const shareApprovedFamily = Effect.fnUntraced(
            function* (accountIds: readonly number[], approved: ReadonlySet<number>) {
                yield* requireHousehold();
                const family = yield* repository.findFamilyAccountIds(accountIds, PERSONAL_SYNC_ZONE);

                if (family.some(id => !approved.has(id))) {
                    return { pending: family, moved: null };
                }

                const moved = yield* moveAccountRows(family, PERSONAL_SYNC_ZONE, HOUSEHOLD_SYNC_ZONE, null);

                return { pending: null, moved };
            },
            effect => Db.transaction(effect)
        );

        const shareAccountsWithConfirmation = Effect.fn('HouseholdShareService.shareAccountsWithConfirmation')(function* (
            accountIds: readonly number[],
            confirmExpansion: Effect.Effect<boolean>
        ) {
            let result = yield* shareApprovedFamily(accountIds, new Set(accountIds));

            while (isDefined(result.pending) && (yield* confirmExpansion)) {
                result = yield* shareApprovedFamily(accountIds, new Set(result.pending));
            }

            yield* alignMovedAccounts(result.moved);
        });

        const shareAccounts = (accountIds: readonly number[]) => shareAccountsWithConfirmation(accountIds, Effect.succeed(true));

        const unshareAccounts = Effect.fn('HouseholdShareService.unshareAccounts')(
            function* (accountIds: readonly number[]) {
                const sharedIds = yield* findSharedAccountIds;
                const family = yield* repository.findFamilyAccountIds(accountIds);

                return yield* moveAccountRows(family, HOUSEHOLD_SYNC_ZONE, PERSONAL_SYNC_ZONE, new Set(sharedIds));
            },
            effect => Db.transaction(effect).pipe(Effect.flatMap(alignMovedAccounts))
        );

        const resolveShareState = (syncZone: string | undefined, id: number, sharedIds: readonly number[]) => {
            if (syncZone !== HOUSEHOLD_SYNC_ZONE) {
                return HouseholdShareStateEnum.PRIVATE;
            }

            return sharedIds.includes(id) ? HouseholdShareStateEnum.SHARED_BY_ME : HouseholdShareStateEnum.SHARED_BY_OTHER;
        };

        return {
            isAvailable,
            findShareEverything: repository.findShareEverything,
            findShareEverythingState: Effect.fn('HouseholdShareService.findShareEverythingState')(function* () {
                const isHouseholdAvailable = yield* isAvailable;
                const isEnabled = yield* repository.findShareEverything;

                return { isAvailable: isHouseholdAvailable, isEnabled } satisfies HouseholdShareEverythingStateInterface;
            }),
            findAccountShareStatus: Effect.fn('HouseholdShareService.findAccountShareStatus')(function* (accountId: number) {
                const household = yield* zoneRegistryRepository.findByLabel(HOUSEHOLD_SYNC_ZONE);
                const accounts = yield* repository.findAccounts([accountId]);
                const sharedIds = yield* findSharedAccountIds;

                return {
                    isAvailable: isDefined(household),
                    state: resolveShareState(accounts.at(0)?.syncZone, accountId, sharedIds)
                } satisfies HouseholdShareStatusInterface;
            }),
            findBudgetShareStatus: Effect.fn('HouseholdShareService.findBudgetShareStatus')(function* (budgetId: number) {
                const household = yield* zoneRegistryRepository.findByLabel(HOUSEHOLD_SYNC_ZONE);
                const budget = yield* repository.findBudget(budgetId);
                const sharedIds = yield* findSharedBudgetIds;

                return {
                    isAvailable: isDefined(household),
                    state: resolveShareState(budget?.syncZone, budgetId, sharedIds)
                } satisfies HouseholdShareStatusInterface;
            }),
            findPrivateSideOwnerName: repository.findPrivateSideOwnerName,
            shareAccountsWithConfirmation,
            findSharedAccountIds,
            findSharedBudgetIds,
            shareAccount: (accountId: number) => shareAccounts([accountId]),
            unshareAccount: (accountId: number) => unshareAccounts([accountId]),
            shareAccounts,
            unshareAccounts,
            setShareEverything: Effect.fn('HouseholdShareService.setShareEverything')(function* (isEnabled: boolean) {
                if (isEnabled) {
                    yield* requireHousehold();
                }

                yield* repository.setShareEverything(isEnabled);
                yield* applyShareEverything();
            }),
            shareBudget: Effect.fn('HouseholdShareService.shareBudget')(function* (budgetId: number) {
                yield* requireHousehold();
                yield* moveBudget(budgetId, PERSONAL_SYNC_ZONE, HOUSEHOLD_SYNC_ZONE, null);
            }),
            unshareBudget: Effect.fn('HouseholdShareService.unshareBudget')(function* (budgetId: number) {
                const sharedIds = yield* findSharedBudgetIds;

                yield* moveBudget(budgetId, HOUSEHOLD_SYNC_ZONE, PERSONAL_SYNC_ZONE, new Set(sharedIds));
            }),
            moveLabelsToPersonal: Effect.fn('HouseholdShareService.moveLabelsToPersonal')(function* () {
                const memo: LabeledMemoType = new Map();

                for (const tableName of ['categories', 'tags'] as const) {
                    for (const id of yield* repository.findLabeledIdsInZone(tableName, HOUSEHOLD_SYNC_ZONE)) {
                        const targetId = yield* ensureLabeled(tableName, id, PERSONAL_SYNC_ZONE, memo);

                        if (targetId !== id) {
                            yield* repository.repointLabelReferences(tableName, id, targetId);
                        }
                    }
                }
            }),
            alignZones,
            reconcile: Effect.fn('HouseholdShareService.reconcile')(function* () {
                yield* applyShareEverything();
                yield* alignZones();
            })
        };
    })
}) {
    static readonly layer = Layer.effect(HouseholdShareService, HouseholdShareService.make).pipe(
        Layer.provide([
            HouseholdShareRepository.layer,
            HouseholdTakenTransactionRepository.layer,
            SyncOutboxRepository.layer,
            SyncApplyStateRepository.layer,
            SyncZoneRegistryRepository.layer,
            TransactionYieldRepository.layer
        ])
    );
}
