import {
    YIELD_TO_UI,
    CategoryEntityTable,
    TagEntityTable,
    HOUSEHOLD_SYNC_ZONE,
    PERSONAL_SYNC_ZONE,
    SyncOutboxOperationEnum,
    SyncRecordTypeEnum,
    SyncApplyStateRepository,
    TransactionYieldRepository,
    deriveSyncId,
    generateSyncId,
    SYNC_MOVED_FROM_MARKER_PREFIX,
    SYNC_MOVED_TO_MARKER_PREFIX
} from '@budgie/contracts';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { isDefined, isNotEmptyArray } from '@rnw-community/shared';

import { SyncOutboxRepository } from '../../outbox/repository/sync-outbox.repository';
import { HouseholdShareRepository } from '../repository/household-share.repository';
import { HouseholdTakenTransactionRepository } from '../repository/household-taken-transaction.repository';

import type { HouseholdRowIdentityInterface } from '../interface/household-row-identity.interface';
import type { Db, DbError } from '@budgie/contracts';

const ALIGNMENT_BATCH_SIZE = 100;
const TAKEN_TRANSACTION_NAMESPACE = '63223f2a-9706-4646-8d17-4edc649fbb8b';
const BUDGET_CHILD_TABLES = ['budget_category_limits', 'budget_sinking_funds', 'budget_limit_changes'] as const;

type LabeledTableType = 'categories' | 'tags';
type LabeledMemoType = Map<string, number>;
type AccountType = HouseholdRowIdentityInterface & { readonly integrationId: number | null };
type BudgetType = HouseholdRowIdentityInterface & { readonly tagId: number | null };

export class HouseholdZoneMoveService extends Context.Service<HouseholdZoneMoveService>()('@budgie/cloud-sync/HouseholdZoneMoveService', {
    make: Effect.gen(function* () {
        const repository = yield* HouseholdShareRepository;
        const takenTransactionRepository = yield* HouseholdTakenTransactionRepository;
        const outboxRepository = yield* SyncOutboxRepository;
        const applyStateRepository = yield* SyncApplyStateRepository;
        const transactionYieldRepository = yield* TransactionYieldRepository;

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
            const existingId = yield* repository.findSameLabelId(tableName, zone, id);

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

                        if (
                            first.isEntriesPending === 1 &&
                            newHome === HOUSEHOLD_SYNC_ZONE &&
                            transactionEntries.some(entry => entry.entryZone === newHome)
                        ) {
                            yield* enqueueSave(SyncRecordTypeEnum.TRANSACTION, newHome, first.transactionSyncId, ['transaction_entries']);
                        }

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

        const alignTransactionIds = Effect.fnUntraced(function* (
            misalignedIds: readonly number[],
            memo: LabeledMemoType,
            isRestoring: boolean = false
        ) {
            const replacedIds = isRestoring ? new Set<number>() : yield* applyStateRepository.withoutTriggers(renameTakenTransactions());
            const transactionIds = misalignedIds.filter(id => !replacedIds.has(id));

            for (let offset = 0; offset < transactionIds.length; offset += ALIGNMENT_BATCH_SIZE) {
                yield* applyStateRepository.withoutTriggers(alignBatch(transactionIds.slice(offset, offset + ALIGNMENT_BATCH_SIZE), memo));

                if (!isRestoring) {
                    yield* YIELD_TO_UI;
                }
            }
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

        const moveAccounts = Effect.fn('HouseholdZoneMoveService.moveAccounts')(function* (
            accounts: readonly AccountType[],
            from: string,
            to: string
        ) {
            const accountIds = accounts.map(({ id }) => id);
            const memo: LabeledMemoType = new Map();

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

        return {
            moveAccounts,
            ensureCategory: (id: number, zone: string, memo: LabeledMemoType) => ensureLabeled('categories', id, zone, memo),
            alignMovedAccounts: Effect.fn('HouseholdZoneMoveService.alignMovedAccounts')(function* (
                moved: Effect.Success<ReturnType<typeof moveAccounts>> | null,
                isRestoring: boolean = false
            ) {
                if (!isDefined(moved)) {
                    return;
                }

                const { accountIds, memo } = moved;
                const transactionIds = yield* repository.findTransactionIdsOnAccounts(accountIds, isRestoring);

                yield* alignTransactionIds(transactionIds, memo, isRestoring);
                yield* transactionYieldRepository.clearCrossZoneSources.pipe(Effect.when(repository.hasCrossZoneYieldSources));
            }),
            moveBudget: Effect.fn('HouseholdZoneMoveService.moveBudget')(function* (budget: BudgetType, from: string, to: string) {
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
            }),
            alignZones: Effect.fn('HouseholdZoneMoveService.alignZones')(function* () {
                const transactionIds = yield* repository.findMisalignedTransactionIds;

                if (isNotEmptyArray(transactionIds)) {
                    yield* alignTransactionIds(transactionIds, new Map());
                }

                yield* alignLabels();
                yield* alignIntegrations();
                yield* transactionYieldRepository.clearCrossZoneSources.pipe(Effect.when(repository.hasCrossZoneYieldSources));
            }),
            moveLabelsToPersonal: Effect.fn('HouseholdZoneMoveService.moveLabelsToPersonal')(function* () {
                const memo: LabeledMemoType = new Map();

                for (const tableName of ['categories', 'tags'] as const) {
                    for (const id of yield* repository.findLabeledIdsInZone(tableName, HOUSEHOLD_SYNC_ZONE)) {
                        const targetId = yield* ensureLabeled(tableName, id, PERSONAL_SYNC_ZONE, memo);

                        if (targetId !== id) {
                            yield* repository.repointLabelReferences(tableName, id, targetId);
                        }
                    }
                }
            })
        };
    })
}) {
    static readonly layer = Layer.effect(HouseholdZoneMoveService, HouseholdZoneMoveService.make).pipe(
        Layer.provide([
            HouseholdShareRepository.layer,
            HouseholdTakenTransactionRepository.layer,
            SyncOutboxRepository.layer,
            SyncApplyStateRepository.layer,
            TransactionYieldRepository.layer
        ])
    );
}
