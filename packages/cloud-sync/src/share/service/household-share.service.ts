import {
    YIELD_TO_UI,
    Db,
    CategoryEntityTable,
    TagEntityTable,
    HOUSEHOLD_SYNC_ZONE,
    OWN_SYNC_ZONES,
    PERSONAL_SYNC_ZONE,
    SyncOutboxOperationEnum,
    SyncRecordTypeEnum,
    SyncApplyStateRepository,
    SyncZoneRegistryRepository,
    TransactionYieldRepository,
    deriveSyncId,
    generateSyncId,
    SYNC_MOVED_FROM_MARKER_PREFIX,
    SYNC_MOVED_TO_MARKER_PREFIX
} from '@budgie/contracts';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { isDefined, isEmptyArray, isNotEmptyArray } from '@rnw-community/shared';

import { syncAccountBalanceRefresherLayer } from '../../apply/layer/sync-account-balance-refresher.layer';
import { CLOUD_SYNC_RECORDS } from '../../engine/constant/cloud-sync-records.constant';
import { SyncOutboxRepository } from '../../outbox/repository/sync-outbox.repository';
import { SyncFamilyCopyService } from '../../own/service/sync-family-copy.service';
import { HouseholdShareStateEnum } from '../enum/household-share-state.enum';
import { HouseholdShareRepository } from '../repository/household-share.repository';
import { HouseholdTakenTransactionRepository } from '../repository/household-taken-transaction.repository';

import type { HouseholdShareEverythingStateInterface } from '../interface/household-share-everything-state.interface';
import type { HouseholdShareStatusInterface } from '../interface/household-share-status.interface';
import type { DbError } from '@budgie/contracts';

const ALIGNMENT_BATCH_SIZE = 100;
const TAKEN_TRANSACTION_NAMESPACE = '63223f2a-9706-4646-8d17-4edc649fbb8b';
const BUDGET_CHILD_TABLES = ['budget_category_limits', 'budget_sinking_funds', 'budget_limit_changes'] as const;

type LabeledTableType = 'categories' | 'tags';
type SharedTableType = 'accounts' | 'budgets';
type LabeledMemoType = Map<string, number>;

export class HouseholdShareService extends Context.Service<HouseholdShareService>()('@budgie/cloud-sync/HouseholdShareService', {
    make: Effect.gen(function* () {
        const repository = yield* HouseholdShareRepository;
        const takenTransactionRepository = yield* HouseholdTakenTransactionRepository;
        const outboxRepository = yield* SyncOutboxRepository;
        const applyStateRepository = yield* SyncApplyStateRepository;
        const zoneRegistryRepository = yield* SyncZoneRegistryRepository;
        const transactionYieldRepository = yield* TransactionYieldRepository;

        const familyCopyService = yield* SyncFamilyCopyService;

        const isSwitched = zoneRegistryRepository
            .findByLabel(PERSONAL_SYNC_ZONE)
            .pipe(Effect.map(zone => zone?.zoneName.startsWith(CLOUD_SYNC_RECORDS.ownZonePrefix) ?? false));

        const isAvailable = Effect.gen(function* () {
            const household = yield* zoneRegistryRepository.findByLabel(HOUSEHOLD_SYNC_ZONE);

            return isDefined(household) && (!(yield* isSwitched) || (yield* familyCopyService.findSharing()).isMember);
        });

        const findSharedIds = Effect.fnUntraced(function* (tableName: SharedTableType) {
            if (yield* isSwitched) {
                const { syncIds } = yield* familyCopyService.findSharing();

                return yield* repository.findOwnIds(tableName, syncIds);
            }

            return yield* tableName === 'accounts'
                ? repository.findAccountIdsSharedByThisUser(HOUSEHOLD_SYNC_ZONE)
                : repository.findBudgetIdsSharedByThisUser(HOUSEHOLD_SYNC_ZONE);
        });

        const findSharedAccountIds = findSharedIds('accounts');
        const findSharedBudgetIds = findSharedIds('budgets');

        const shareCopies = (tableName: SharedTableType, syncIds: readonly string[], isShared: boolean) =>
            Db.mutation(
                { type: 'update', tables: [tableName] },
                Db.transaction(Effect.forEach(syncIds, syncId => familyCopyService.share(syncId, isShared), { discard: true }))
            );

        const requireHousehold = Effect.fnUntraced(function* () {
            if (!(yield* isAvailable)) {
                return yield* Effect.die(new Error('No household exists on this device'));
            }
        });

        const enqueueSave = (recordType: SyncRecordTypeEnum, syncZone: string, syncId: string, changedColumns: readonly string[]) =>
            outboxRepository.enqueue({
                recordType,
                syncZone,
                syncId,
                operation: SyncOutboxOperationEnum.SAVE,
                changedColumns: JSON.stringify(changedColumns)
            });

        const enqueueMove = (recordType: SyncRecordTypeEnum, syncId: string, from: string, to: string) =>
            enqueueSave(recordType, to, syncId, [`${SYNC_MOVED_FROM_MARKER_PREFIX}${from}`]).pipe(
                Effect.andThen(
                    outboxRepository.enqueue({
                        recordType,
                        syncZone: from,
                        syncId,
                        operation: SyncOutboxOperationEnum.DELETE,
                        changedColumns: JSON.stringify(to === HOUSEHOLD_SYNC_ZONE ? [`${SYNC_MOVED_TO_MARKER_PREFIX}${to}`] : [])
                    })
                )
            );

        const ensureLabeled: (
            tableName: LabeledTableType,
            id: number,
            zone: string,
            memo: LabeledMemoType
        ) => Effect.Effect<number, DbError, Db> = Effect.fnUntraced(function* (tableName, id, zone, memo) {
            const memoKey = `${tableName}|${zone}|${id}`;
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
            const misalignedGroupTransactionIds = new Set(
                (yield* repository.findTransactionsWithMisalignedRejectedGroups(transactionIds)).map(({ id }) => id)
            );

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

                    for (const zone of new Set(misplacedEntries.map(entry => entry.accountZone))) {
                        yield* repository.setEntryZone(
                            misplacedEntries.filter(entry => entry.accountZone === zone).map(entry => entry.entryId),
                            zone
                        );
                    }

                    for (const entry of recategorized) {
                        if (isDefined(entry.categoryId)) {
                            const categoryId = yield* ensureLabeled('categories', entry.categoryId, entry.accountZone, memo);

                            yield* repository.setEntryCategory(entry.entryId, categoryId);
                        }
                    }

                    for (const tag of retagged) {
                        const tagId = yield* ensureLabeled('tags', tag.tagId, newHome, memo);

                        yield* repository.setTransactionTag(tag.rowId, tagId, newHome);
                    }

                    const isEntryChanged = isNotEmptyArray(misplacedEntries) || isNotEmptyArray(recategorized) || isNotEmptyArray(retagged);

                    if (oldHome !== newHome || isRejectedGroupMisaligned || transactionTags.some(tag => tag.rowZone !== newHome)) {
                        yield* repository.setTransactionChildrenZone(transactionId, newHome);
                    }

                    if (oldHome !== newHome) {
                        yield* enqueueMove(SyncRecordTypeEnum.TRANSACTION, first.transactionSyncId, oldHome, newHome);
                        yield* outboxRepository.enqueueSourcesOf(transactionId);
                    } else if (isEntryChanged || isRejectedGroupMisaligned) {
                        yield* enqueueSave(SyncRecordTypeEnum.TRANSACTION, newHome, first.transactionSyncId, [
                            ...(isEntryChanged ? ['transaction_entries'] : []),
                            ...(isNotEmptyArray(retagged) ? ['transaction_tags'] : []),
                            ...(isRejectedGroupMisaligned ? ['transaction_rejected_groups'] : [])
                        ]);
                    }
                }
            }

            for (const transaction of yield* repository.findTransactionsWithMisalignedRejectedGroups(transactionIds)) {
                yield* repository.setTransactionChildrenZone(transaction.id, transaction.syncZone);
                yield* enqueueSave(SyncRecordTypeEnum.TRANSACTION, transaction.syncZone, transaction.syncId, [
                    'transaction_rejected_groups'
                ]);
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
            const isCopied = yield* isSwitched;
            const accounts = (yield* repository.findAccounts(family)).filter(
                account => account.syncZone === (isCopied ? PERSONAL_SYNC_ZONE : from) && (!isDefined(ownedIds) || ownedIds.has(account.id))
            );
            const accountIds = accounts.map(({ id }) => id);
            const memo: LabeledMemoType = new Map();

            if (isEmptyArray(accounts)) {
                return null;
            }

            if (isCopied) {
                yield* shareCopies(
                    'accounts',
                    accounts.map(({ syncId }) => syncId),
                    to === HOUSEHOLD_SYNC_ZONE
                );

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
            const isCopied = yield* isSwitched;
            const sourceZone = isCopied ? PERSONAL_SYNC_ZONE : from;

            if (!isDefined(budget) || budget.syncZone !== sourceZone || (isDefined(ownedIds) && !ownedIds.has(budgetId))) {
                return;
            }

            if (isCopied) {
                yield* shareCopies('budgets', [budget.syncId], to === HOUSEHOLD_SYNC_ZONE);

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
                const sharedIds = yield* findSharedAccountIds;
                const family = (yield* repository.findFamilyAccountIds(accountIds, PERSONAL_SYNC_ZONE)).filter(
                    id => !sharedIds.includes(id)
                );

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
            if (isDefined(syncZone) && !OWN_SYNC_ZONES.includes(syncZone)) {
                return HouseholdShareStateEnum.SHARED_BY_OTHER;
            }

            if (sharedIds.includes(id)) {
                return HouseholdShareStateEnum.SHARED_BY_ME;
            }

            return syncZone === HOUSEHOLD_SYNC_ZONE ? HouseholdShareStateEnum.SHARED_BY_OTHER : HouseholdShareStateEnum.PRIVATE;
        };

        return {
            isAvailable,
            findShareEverything: repository.findShareEverything,
            findShareEverythingState: Effect.fn('HouseholdShareService.findShareEverythingState')(function* () {
                const isHouseholdAvailable = yield* isAvailable;
                const includesLaterAccounts = !(yield* isSwitched);
                const sharedIds = yield* findSharedAccountIds;
                const liveIds = yield* repository.findLiveAccountIds;
                const isEnabled = includesLaterAccounts
                    ? yield* repository.findShareEverything
                    : isNotEmptyArray(liveIds) && liveIds.every(id => sharedIds.includes(id));

                return {
                    isAvailable: isHouseholdAvailable,
                    isEnabled,
                    includesLaterAccounts
                } satisfies HouseholdShareEverythingStateInterface;
            }),
            findAccountShareStatus: Effect.fn('HouseholdShareService.findAccountShareStatus')(function* (accountId: number) {
                const accounts = yield* repository.findAccounts([accountId]);
                const sharedIds = yield* findSharedAccountIds;

                return {
                    isAvailable: yield* isAvailable,
                    state: resolveShareState(accounts.at(0)?.syncZone, accountId, sharedIds)
                } satisfies HouseholdShareStatusInterface;
            }),
            findBudgetShareStatus: Effect.fn('HouseholdShareService.findBudgetShareStatus')(function* (budgetId: number) {
                const budget = yield* repository.findBudget(budgetId);
                const sharedIds = yield* findSharedBudgetIds;

                return {
                    isAvailable: yield* isAvailable,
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

                if (yield* isSwitched) {
                    const accountIds = yield* repository.findLiveAccountIds;
                    const target = isEnabled ? HOUSEHOLD_SYNC_ZONE : PERSONAL_SYNC_ZONE;

                    yield* moveAccountRows(accountIds, PERSONAL_SYNC_ZONE, target, null);
                } else {
                    yield* repository.setShareEverything(isEnabled);
                    yield* applyShareEverything();
                }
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
            TransactionYieldRepository.layer,
            SyncFamilyCopyService.layer.pipe(Layer.provide(syncAccountBalanceRefresherLayer))
        ])
    );
}
