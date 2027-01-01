import { UnconsolidationService } from '@budgie/consolidation';
import {
    CategoryRepository,
    CategorySourceEnum,
    HOUSEHOLD_SYNC_ZONE,
    isPreExistingCanonical,
    PERSONAL_SYNC_ZONE,
    SyncApplyStateRepository,
    SyncRecordTypeEnum,
    TransactionConsolidationTypeEnum,
    TransactionEntryKindEnum,
    TransactionEntryTypeEnum
} from '@budgie/contracts';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { isDefined, isEmptyArray, isEmptyString, isNotEmptyArray, isNotEmptyString, isNumber } from '@rnw-community/shared';

import { deriveTransactionLinkId } from '../../mapping/utils/derive-transaction-link-id.util';
import { SyncOutboxRepository } from '../../outbox/repository/sync-outbox.repository';
import { SYNC_LOST_MERGE_ID } from '../constant/sync-lost-merge-id.constant';
import { SyncAccountOwnershipRepository } from '../repository/sync-account-ownership.repository';
import { SyncApplyRepository } from '../repository/sync-apply.repository';
import { SyncLeavingAccountRepository } from '../repository/sync-leaving-account.repository';
import { SyncMergeRepository } from '../repository/sync-merge.repository';
import { SyncPendingRepository } from '../repository/sync-pending.repository';
import { decideMergeParent } from '../utils/decide-merge-parent.util';
import { isSameEntryContent } from '../utils/is-same-entry-content.util';

import type { DecodedSyncRecordInterface } from '../../mapping/interface/decoded-sync-record.interface';
import type { SyncRowReferenceInterface } from '../../mapping/interface/sync-row-reference.interface';
import type { SyncEntrySetInputInterface } from '../interface/sync-entry-set-input.interface';
import type { SyncMergeParentContextInterface } from '../interface/sync-merge-parent-context.interface';
import type { SyncCellType } from '../type/sync-cell.type';
import type { SyncResolutionsType } from '../type/sync-resolutions.type';

export class SyncMergeService extends Context.Service<SyncMergeService>()('@budgie/cloud-sync/SyncMergeService', {
    make: Effect.gen(function* () {
        const repository = yield* SyncMergeRepository;
        const leavingAccountRepository = yield* SyncLeavingAccountRepository;
        const ownershipRepository = yield* SyncAccountOwnershipRepository;
        const applyRepository = yield* SyncApplyRepository;
        const pendingRepository = yield* SyncPendingRepository;
        const categoryRepository = yield* CategoryRepository;
        const outboxRepository = yield* SyncOutboxRepository;
        const unconsolidationService = yield* UnconsolidationService;
        const applyStateRepository = yield* SyncApplyStateRepository;

        const accountColumns = ['transaction_entries', 'from_account_id', 'to_account_id', 'type', 'exchange_rate'];
        const parentColumn = 'consolidation_parent_transaction_id';
        const inPlaceTypes = new Set<unknown>([
            TransactionConsolidationTypeEnum.REFUND,
            TransactionConsolidationTypeEnum.MANUAL_EXPENSE_DUPLICATE
        ]);
        const parentProperty: string = 'consolidationParentTransactionId';
        const sideOf = (cells: Readonly<Record<string, SyncCellType>> | null) => ({
            parent: isDefined(cells) && !(parentProperty in cells) ? SYNC_LOST_MERGE_ID : (cells?.[parentProperty] ?? null),
            isMarked: cells?.['refundAutoPairDisabled'] === 1
        });

        const resolveType = Effect.fnUntraced(function* (
            transactionLocalId: number,
            merged: Readonly<Record<string, SyncCellType>>,
            { base, local, server }: SyncMergeParentContextInterface
        ) {
            const { consolidationType: localType } = local;
            const { consolidationType: serverType } = server;

            if (isDefined(localType) && !isDefined(serverType)) {
                const [state] = yield* repository.findStates([transactionLocalId]);

                return { ...merged, consolidationType: state.sourceCount === 0 ? null : localType };
            }

            return isDefined(serverType) && !isDefined(localType) && base?.['consolidationType'] !== serverType
                ? { ...merged, consolidationType: serverType }
                : merged;
        });

        const endMerges = Effect.fnUntraced(function* (leftIds: readonly number[]) {
            const states = yield* repository.findStates(leftIds);
            const leftStates = states.filter(
                state =>
                    isDefined(state.consolidationType) &&
                    !isDefined(state.deletedAt) &&
                    (!isPreExistingCanonical(state) || state.sourceCount === 0)
            );
            const endedIds = leftStates.map(({ id }) => id);

            if (isEmptyArray(endedIds)) {
                return [];
            }

            const family = yield* repository.withOuterMerges(
                endedIds,
                leftStates.filter(state => !isPreExistingCanonical(state)).map(({ id }) => id)
            );
            const orderedIds = family.map(({ id }) => id);
            const endingIds = new Set([...endedIds, ...family.filter(row => row.isAroundGenerated === 1).map(({ id }) => id)]);
            const ended = (yield* repository.findStates(orderedIds)).filter(
                state => endingIds.has(state.id) || !isPreExistingCanonical(state)
            );
            const accountIds = yield* unconsolidationService.collectAffectedAccountIds(orderedIds);
            const sources = yield* repository.findSourceIds(ended.map(({ id }) => id));

            yield* Effect.forEach(ended, ({ id }) => unconsolidationService.unconsolidateById(id), { discard: true });
            yield* repository.clearTypes(
                leftStates.filter(state => isPreExistingCanonical(state) && isDefined(state.parentId)).map(({ id }) => id)
            );
            yield* pendingRepository.removeAppliedPending(ended);

            yield* repository.forgetChanges([parentColumn], sources);
            yield* repository.forgetChanges(
                ['transaction_entries'],
                sources.filter(({ isEdited }) => isEdited === 0)
            );

            return accountIds;
        });

        const dissolve = Effect.fnUntraced(function* (
            ids: readonly number[],
            tableName: string,
            returningSyncId: string | null,
            neighborIds: readonly number[] = []
        ) {
            const accountIds = yield* unconsolidationService.collectAffectedAccountIds(ids);
            const sources = yield* repository.findSourceIds(ids);
            const transactionIds = [...ids, ...sources.map(({ id }) => id)];

            yield* isDefined(returningSyncId)
                ? repository.holdUntilReturned(tableName, returningSyncId, [...transactionIds, ...neighborIds])
                : Effect.void;
            yield* Effect.forEach(ids, id => unconsolidationService.unconsolidateById(id), { discard: true });

            return { accountIds, transactionIds };
        });

        const releaseRows = Effect.fnUntraced(function* (tableName: string, localId: number, syncId: string, isReturning: boolean) {
            if (tableName === 'categories') {
                yield* repository.clearReference('transaction_entries', 'category_id', localId);
                yield* categoryRepository.deleteLearnedById(localId);
            }

            if (tableName !== 'accounts') {
                return { accountIds: [], transactionIds: [] };
            }

            const transactions = yield* repository.findTransactionsOfAccount(localId);
            const mergeIds = transactions.filter(({ isMerge }) => isMerge === 1).map(({ id }) => id);
            const ids = (yield* repository.withOuterMerges(mergeIds)).map(({ id }) => id);
            const { accountIds, transactionIds } = yield* dissolve(
                ids,
                tableName,
                isReturning ? syncId : null,
                transactions.map(({ id }) => id)
            );

            yield* outboxRepository.uploadDeletionsOfAccount(localId);
            yield* repository.deleteBalance(localId);
            yield* repository.clearReference('settings', 'default_account_id', localId);

            const counterpartIds = yield* repository.findCounterpartAccountIds(localId);

            return { accountIds: [...accountIds, ...counterpartIds], transactionIds: isReturning ? [] : transactionIds };
        });

        const releaseAccount = Effect.fnUntraced(function* (
            localId: number,
            syncId: string,
            families: Effect.Success<ReturnType<typeof leavingAccountRepository.findMergeFamilies>>
        ) {
            const released = yield* applyStateRepository.withTriggers(releaseRows('accounts', localId, syncId, false));
            const halves = yield* leavingAccountRepository.findPrivateHalves(localId, families);
            const counted = halves.filter(({ isCounted }) => isCounted === 1);
            const feeOnlyIds = counted.filter(({ hasUncountedFee }) => hasUncountedFee === 1).map(({ id }) => id);
            const countedIds = counted.filter(({ hasUncountedFee }) => hasUncountedFee === 0).map(({ id }) => id);
            const halfIds = [...halves.filter(({ isCounted }) => isCounted === 0).map(({ id }) => id), ...feeOnlyIds];

            yield* applyStateRepository.withTriggers(
                Effect.andThen(
                    Effect.forEach(countedIds, id => applyRepository.deleteRow('transactions', id)),
                    leavingAccountRepository.keepOnlyFees(feeOnlyIds)
                )
            );
            yield* leavingAccountRepository.removeAccountFrom(halfIds, localId);
            yield* Effect.flatMap(repository.findStates(halfIds), states => outboxRepository.enqueueTransactionSaves(states));

            return { ...released, syncId, hasPrivateHalves: isNotEmptyArray(halfIds) };
        });

        const releaseAccounts = Effect.fn('SyncMergeService.releaseAccounts')(function* (
            accounts: readonly { readonly id: number; readonly syncId: string }[]
        ) {
            const families = yield* leavingAccountRepository.findMergeFamilies(accounts.map(({ id }) => id));

            return yield* Effect.forEach(accounts, ({ id, syncId }) => releaseAccount(id, syncId, families));
        });

        const bankFields = ['externalId', 'operationInstrumentId', 'operationAmount', 'toIban', 'mccCategoryId', 'providerBalance'];
        const isMovedEntry = (
            original: SyncEntrySetInputInterface['local'][number],
            moved: SyncEntrySetInputInterface['local'][number],
            externalId: unknown
        ) => {
            const isPrincipal = original['type'] !== TransactionEntryTypeEnum.FEE;
            const isBlankIdCleared = isPrincipal && isEmptyString(original['externalId']) && !isDefined(moved['externalId']);
            const isChosen = isPrincipal && moved['categorySource'] === CategorySourceEnum.USER && isNumber(moved['categoryId']);
            const isCleared =
                isPrincipal &&
                isNotEmptyString(externalId) &&
                original['externalId'] === externalId &&
                isDefined(original['operationInstrumentId']) === isDefined(original['operationAmount']) &&
                bankFields.every(field => !isDefined(moved[field])) &&
                moved['exchangeRate'] === 1;

            return isSameEntryContent(
                [moved],
                [original],
                property =>
                    property !== 'accountId' &&
                    !(isBlankIdCleared && property === 'externalId') &&
                    !(isChosen && ['categoryId', 'categorySource'].includes(property)) &&
                    !(isCleared && (property === 'exchangeRate' || bankFields.includes(property)))
            );
        };

        const findMove = (
            base: SyncEntrySetInputInterface['local'],
            edited: SyncEntrySetInputInterface['local'],
            other: SyncEntrySetInputInterface['local'],
            externalId: unknown
        ) => {
            const byId = new Map(edited.map(row => [row['syncId'], row]));
            const principal = base.find(
                ({ type, syncId, accountId }) => type !== TransactionEntryTypeEnum.FEE && byId.get(syncId)?.['accountId'] !== accountId
            );

            if (!isDefined(principal)) {
                return null;
            }

            const previousId = principal['accountId'];
            const accountId = byId.get(principal['syncId'])?.['accountId'];
            const rows = [];

            for (const original of base.filter(row => row['accountId'] === previousId)) {
                const moved = byId.get(original['syncId']);
                const unchanged = other.find(row => row['syncId'] === original['syncId']);

                if (
                    !isDefined(moved) ||
                    moved['accountId'] !== accountId ||
                    !isDefined(unchanged) ||
                    !isSameEntryContent([unchanged], [original]) ||
                    !isMovedEntry(original, moved, externalId)
                ) {
                    return null;
                }

                rows.push(moved);
            }

            return { previousId, accountId, rows };
        };

        return {
            releaseAccounts,
            findOppositeMove: Effect.fn('SyncMergeService.findOppositeMove')(function* (
                base: SyncEntrySetInputInterface['local'],
                local: SyncEntrySetInputInterface['local'],
                server: SyncEntrySetInputInterface['server'],
                externalId: unknown
            ) {
                if (
                    base.length !== (base.some(row => row['type'] === TransactionEntryTypeEnum.FEE) ? 3 : 2) ||
                    local.length !== base.length ||
                    server.length !== base.length ||
                    new Set(base.map(row => row['syncId'])).size !== base.length ||
                    ![TransactionEntryTypeEnum.CREDIT, TransactionEntryTypeEnum.DEBIT].every(type =>
                        base.some(row => row['type'] === type)
                    ) ||
                    base.some(
                        ({ syncId, kind, deletedAt }) =>
                            !isNotEmptyString(syncId) || kind !== TransactionEntryKindEnum.PRIMARY || isDefined(deletedAt)
                    )
                ) {
                    return null;
                }

                const here = findMove(base, local, server, externalId);
                const there = findMove(base, server, local, externalId);

                return isNumber(here?.previousId) &&
                    isNumber(here.accountId) &&
                    isNumber(there?.previousId) &&
                    isNumber(there.accountId) &&
                    here.previousId !== there.previousId &&
                    here.rows.length + there.rows.length === base.length &&
                    here.accountId !== there.accountId &&
                    (yield* repository.canMoveSharedEntry(here.previousId, here.accountId)) &&
                    (yield* repository.canMoveSharedEntry(there.previousId, there.accountId))
                    ? there.rows
                    : null;
            }),
            releaseCascades: Effect.fn('SyncMergeService.releaseCascades')(function* (tableName: string, localId: number, syncId: string) {
                const isReturning = tableName === 'accounts' && (yield* ownershipRepository.isOwnShared(localId));

                if (tableName === 'accounts' && !isReturning) {
                    const [released] = yield* releaseAccounts([{ id: localId, syncId }]);

                    return released;
                }

                const release = releaseRows(tableName, localId, syncId, isReturning);

                return yield* isReturning ? release : applyStateRepository.withTriggers(release);
            }),
            forgetMovedFromAccount: Effect.fn('SyncMergeService.forgetMovedFromAccount')(function* (
                accountId: number,
                accountSyncId: string
            ) {
                const isReturning = yield* ownershipRepository.isOwnShared(accountId);
                const moved = yield* repository.findMovedFromAccount(accountId, accountSyncId, !isReturning);

                yield* repository.forgetChanges(accountColumns, moved);

                return moved;
            }),
            isGenerated: ({ recordType, rows: [{ values }] }: DecodedSyncRecordInterface): boolean =>
                recordType === SyncRecordTypeEnum.TRANSACTION &&
                isDefined(values['consolidationType']) &&
                !isDefined(values['externalId']) &&
                !isDefined(values['externalSource']) &&
                !inPlaceTypes.has(values['consolidationType']),
            check: Effect.fn('SyncMergeService.check')(function* (
                { recordName, rows }: DecodedSyncRecordInterface,
                resolutions: SyncResolutionsType,
                heldFor: (names: readonly string[]) => readonly string[]
            ) {
                const names = [recordName, deriveTransactionLinkId(recordName)];
                const claims = new Map(
                    rows.flatMap(row =>
                        row.references
                            .filter(({ column }) => column === 'originalTransactionId')
                            .map(
                                reference => [reference.key, { reference, sourceId: resolutions.get(row)?.get(reference.column) }] as const
                            )
                    )
                );
                const claimedIds = [...claims.values()].map(({ sourceId }) => sourceId).filter(isDefined);
                const waiting = new Set([...heldFor(names), ...(yield* repository.findWaitingFor(names))]);
                const nameSet = new Set(names);
                let unconfirmed: SyncRowReferenceInterface | null = null;
                let isRefused = false;

                for (const [key, { reference, sourceId }] of claims) {
                    const source = isDefined(sourceId) ? yield* repository.findSource(sourceId, claimedIds) : null;
                    const isLeft = isDefined(source)
                        ? source.isGone === 1 || source.isUndone === 1
                        : yield* repository.isDeletionPending(key);
                    const isConfirmed = isDefined(source?.recordParent) && nameSet.has(source.recordParent);

                    isRefused ||= isLeft;

                    if (!isLeft && !isConfirmed && !waiting.has(source?.syncId ?? key)) {
                        unconfirmed = reference;
                    }
                }

                return { isRefused, unconfirmed };
            }),
            resolve: Effect.fn('SyncMergeService.resolve')(function* (
                transactionLocalId: number,
                merged: Readonly<Record<string, SyncCellType>>,
                context: SyncMergeParentContextInterface
            ) {
                const { base, local, server, isLocalChanged, isMergeLost, isMergeNamed, source } = context;
                const serverSide = sideOf(server);
                const parent = decideMergeParent({
                    base: sideOf(base),
                    local: sideOf(local),
                    server: isMergeLost ? { ...serverSide, parent: SYNC_LOST_MERGE_ID } : serverSide,
                    isLocalChanged,
                    isLocalUndone: source?.isUndone === 1,
                    isDeleted: isDefined(merged['deletedAt'])
                });
                const isKeptHere = isLocalChanged && parent === local[parentProperty];
                const isStillQueued = isDefined(parent) ? parent !== server[parentProperty] : isMergeNamed && source?.isUndone === 1;

                return {
                    cells: yield* resolveType(transactionLocalId, { ...merged, [parentProperty]: parent }, context),
                    isParentKept: isKeptHere && isStillQueued,
                    leftMergeIds: [local, server]
                        .map(cells => cells[parentProperty])
                        .filter(isNumber)
                        .filter(mergeId => mergeId !== parent)
                };
            }),
            release: Effect.fn('SyncMergeService.release')(function* (id: number, name: string, zone: string) {
                const accountIds = yield* repository.findAccountIds([id]);
                const outerIds = (yield* repository.withOuterMerges([id])).map(row => row.id).filter(outerId => outerId !== id);
                const sources = yield* repository.findSourceIds([id]);

                yield* repository.forgetChanges([parentColumn], sources);
                yield* unconsolidationService.returnEntries(id);
                yield* repository.deleteCopiesOf(id);

                const isShared = (yield* Effect.forEach(accountIds, accountId => ownershipRepository.isOwnShared(accountId))).includes(
                    true
                );
                const outerStates = zone === HOUSEHOLD_SYNC_ZONE && isShared ? yield* repository.findStates(outerIds) : [];

                if (outerStates.some(({ syncZone }) => syncZone === PERSONAL_SYNC_ZONE)) {
                    const dissolved = yield* dissolve(outerIds, 'transactions', name);

                    return { accountIds: [...accountIds, ...dissolved.accountIds], outerIds: [], sourceIds: [] };
                }

                const naming = yield* repository.findHomesNaming(outerIds, [name, deriveTransactionLinkId(name)]);

                yield* outboxRepository.enqueueTransactionSaves(naming);

                return { accountIds, outerIds, sourceIds: sources.map(source => source.id) };
            }),
            endMerges,
            settle: Effect.fn('SyncMergeService.settle')(function* (touchedIds: readonly number[]) {
                const ids = yield* repository.expand(touchedIds);

                if (isEmptyArray(ids)) {
                    return [];
                }

                const before = yield* repository.findAccountIds(ids);

                yield* repository.restoreTypes(ids);
                const danglingIds = yield* repository.clearDanglingParents(ids);

                yield* repository.forgetChanges([parentColumn], danglingIds);
                yield* repository.moveHome(ids);

                const after = yield* repository.findAccountIds(ids);
                const parentIds = (yield* repository.findStates(ids)).map(({ parentId }) => parentId).filter(isDefined);
                const stale = yield* repository.findStaleHomes([...new Set([...ids, ...parentIds])]);

                yield* outboxRepository.enqueueTransactionSaves(stale);

                return [...new Set([...before, ...after])];
            })
        };
    })
}) {
    static readonly layer = Layer.effect(SyncMergeService, SyncMergeService.make).pipe(
        Layer.provide([
            CategoryRepository.layer,
            SyncAccountOwnershipRepository.layer,
            SyncApplyRepository.layer,
            SyncApplyStateRepository.layer,
            SyncMergeRepository.layer,
            SyncLeavingAccountRepository.layer,
            SyncOutboxRepository.layer,
            SyncPendingRepository.layer,
            UnconsolidationService.layer
        ])
    );
}
