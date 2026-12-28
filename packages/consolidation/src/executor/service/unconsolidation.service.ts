import {
    CategorySourceEnum,
    MccCategoryRepository,
    SettingsRepository,
    Db,
    DebtEventRepository,
    ExternalSourceEnum,
    isPreExistingCanonical,
    TransactionReceiptRepository,
    TransactionRejectedGroupRepository,
    TransactionConsolidationTypeEnum,
    TransactionEntryRepository,
    TransactionRepository,
    TransactionConsolidationRepository,
    TransactionTagsRepository,
    YIELD_TO_UI
} from '@budgie/contracts';
import * as Arr from 'effect/Array';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { isDefined, isNotEmptyArray, isNotEmptyString } from '@rnw-community/shared';

import type { UnconsolidateNestedResultInterface } from '../interface/unconsolidate-nested-result.interface';
import type { TransactionEntityInterface, TransactionEntryEntityInterface } from '@budgie/contracts';

const SEPARATE_SOURCE_TYPES: ReadonlySet<TransactionConsolidationTypeEnum | null> = new Set([
    TransactionConsolidationTypeEnum.REFUND,
    TransactionConsolidationTypeEnum.MANUAL_EXPENSE_DUPLICATE
]);

export class UnconsolidationService extends Context.Service<UnconsolidationService>()('@budgie/consolidation/UnconsolidationService', {
    make: Effect.gen(function* () {
        const transactionEntryRepository = yield* TransactionEntryRepository;
        const transactionReceiptRepository = yield* TransactionReceiptRepository;
        const transactionRepository = yield* TransactionRepository;
        const transactionConsolidationRepository = yield* TransactionConsolidationRepository;
        const transactionTagsRepository = yield* TransactionTagsRepository;
        const mccCategoryRepository = yield* MccCategoryRepository;
        const settingsRepository = yield* SettingsRepository;
        const debtEventRepository = yield* DebtEventRepository;
        const transactionRejectedGroupRepository = yield* TransactionRejectedGroupRepository;

        const restoreSyncedCategory = Effect.fnUntraced(function* (entry: Pick<TransactionEntryEntityInterface, 'id' | 'mccCategoryId'>) {
            const mccCategory = isDefined(entry.mccCategoryId) ? yield* mccCategoryRepository.findById(entry.mccCategoryId) : null;
            const settings = yield* settingsRepository.getSettings();
            const defaultCategoryId = settings.applyMccDefaultCategory ? mccCategory?.defaultCategoryId : null;

            yield* transactionEntryRepository.updateById(
                entry.id,
                isDefined(defaultCategoryId)
                    ? { categoryId: defaultCategoryId, categorySource: CategorySourceEnum.MCC_DEFAULT }
                    : { categoryId: null, categorySource: CategorySourceEnum.USER }
            );
        });

        const isActiveCanonical = (canonical: TransactionEntityInterface): boolean =>
            isDefined(canonical.consolidationType) &&
            !isDefined(canonical.deletedAt) &&
            !isDefined(canonical.consolidationParentTransactionId);

        const restoreManualExpenseDuplicateUserData = Effect.fnUntraced(function* (
            canonicalTransactionId: number,
            outerMergeId: number = canonicalTransactionId
        ) {
            const merges = yield* transactionRepository.findByIdsWithRefundConsolidationHistory([canonicalTransactionId, outerMergeId]);
            const canonical = merges.find(({ id }) => id === canonicalTransactionId);
            const copiedCategoryEntry = merges
                .flatMap(({ entries }) => entries)
                .find(
                    entry =>
                        (entry.originalTransactionId ?? entry.transactionId) === canonicalTransactionId &&
                        entry.categorySource === CategorySourceEnum.MANUAL_EXPENSE_DUPLICATE
                );

            if (!isDefined(canonical)) {
                return;
            }

            const manualTransactionIds = [...new Set(canonical.entries.map(entry => entry.originalTransactionId).filter(isDefined))];

            yield* Effect.forEach(
                manualTransactionIds,
                manualTransactionId =>
                    debtEventRepository.moveByTransactionEntryIds(
                        canonical.entries.filter(entry => entry.originalTransactionId === manualTransactionId).map(entry => entry.id),
                        manualTransactionId
                    ),
                { discard: true }
            );

            const manualTags = yield* transactionTagsRepository.findByTransactionIds(manualTransactionIds);
            const manualTransactions = yield* transactionRepository.findByIds(manualTransactionIds);
            const receiptSource = manualTransactions.find(
                transaction =>
                    transaction.externalSource === ExternalSourceEnum.RECEIPT ||
                    (transaction.externalSource === ExternalSourceEnum.APPLE_PAY_AUTOMATION &&
                        transaction.consolidationType === TransactionConsolidationTypeEnum.MANUAL_EXPENSE_DUPLICATE)
            );

            if (isDefined(receiptSource)) {
                yield* transactionReceiptRepository.moveToTransaction(canonicalTransactionId, receiptSource.id);
            }

            const hasCopiedComment = manualTransactions.some(
                manual => isNotEmptyString(manual.comment) && manual.comment === canonical.comment
            );

            if (!isDefined(copiedCategoryEntry) && !hasCopiedComment) {
                return;
            }

            if (isDefined(copiedCategoryEntry)) {
                yield* restoreSyncedCategory(copiedCategoryEntry);
            }

            yield* transactionTagsRepository.deleteByTransactionIdAndTagIds(
                canonicalTransactionId,
                manualTags.map(tag => tag.tagId)
            );

            if (hasCopiedComment) {
                yield* transactionRepository.updateById(canonicalTransactionId, { comment: '' });
            }
        });

        const returnEntries = Effect.fn('UnconsolidationService.returnEntries')(function* (canonicalId: number) {
            yield* transactionConsolidationRepository.deleteMovedEntriesHeldByOriginalMerges(canonicalId);
            yield* transactionEntryRepository.moveBackToOriginalTransactions(canonicalId);
        });

        const isRetained = Effect.fnUntraced(function* (canonical: TransactionEntityInterface) {
            return isPreExistingCanonical(canonical) || (yield* transactionConsolidationRepository.isRetypedTransfer(canonical.id));
        });

        const deleteCanonicals = Effect.fnUntraced(function* (ids: number[]) {
            yield* transactionTagsRepository.deleteByTransactionIds(ids);
            yield* transactionEntryRepository.deleteLiveLedgerByTransactionIds(ids);
            yield* transactionRepository.deleteByIds(ids);
        });

        const unconsolidateCanonical = Effect.fnUntraced(function* (canonical: TransactionEntityInterface) {
            if (canonical.consolidationType === TransactionConsolidationTypeEnum.MANUAL_EXPENSE_DUPLICATE) {
                yield* restoreManualExpenseDuplicateUserData(canonical.id);
            }

            const isKept = yield* isRetained(canonical);

            yield* returnEntries(canonical.id);
            yield* transactionConsolidationRepository.clearConsolidationParents([canonical.id]);

            if (isKept) {
                yield* transactionConsolidationRepository.setConsolidationType(canonical.id, null);

                return;
            }

            yield* deleteCanonicals([canonical.id]);
        });

        const yieldBatchSize = 25;

        const collectBatchImpact = Effect.fnUntraced(function* (canonicalIds: readonly number[], excludedRestoredAccountId?: number) {
            if (!isNotEmptyArray(canonicalIds)) {
                return { affectedAccountIds: [], restoredTransactionIds: [] } satisfies UnconsolidateNestedResultInterface;
            }

            const canonicals = yield* transactionRepository.findByIdsWithRefundConsolidationHistory([...canonicalIds]);
            const transactionIds = [
                ...new Set([
                    ...canonicalIds,
                    ...canonicals.flatMap(canonical => canonical.entries.map(entry => entry.originalTransactionId).filter(isDefined))
                ])
            ];
            const [directDebtEvents, debtAttachments] = yield* Effect.all([
                debtEventRepository.findByTransactionIds(canonicalIds),
                debtEventRepository.findAttachmentsByTransactionIds(transactionIds)
            ]);
            const affectedAccountIds = [
                ...new Set(
                    [
                        ...canonicals.flatMap(canonical => [
                            canonical.fromAccountId,
                            canonical.toAccountId,
                            ...canonical.entries.map(entry => entry.accountId)
                        ]),
                        ...directDebtEvents.map(debtEvent => debtEvent.debtAccountId),
                        ...debtAttachments.map(attachment => attachment.debtAccountId)
                    ].filter(isDefined)
                )
            ];
            const restoredTransactionIds = isDefined(excludedRestoredAccountId)
                ? [
                      ...new Set(
                          canonicals
                              .flatMap(canonical => canonical.entries)
                              .filter(entry => entry.accountId !== excludedRestoredAccountId)
                              .map(entry => entry.originalTransactionId)
                              .filter(isDefined)
                      )
                  ]
                : [];

            return { affectedAccountIds, restoredTransactionIds } satisfies UnconsolidateNestedResultInterface;
        });

        const unconsolidateById = Effect.fn('UnconsolidationService.unconsolidateById')(
            function* (transactionId: number) {
                const canonical = yield* transactionRepository.getByIdRaw(transactionId);

                if (!isDefined(canonical) || !isActiveCanonical(canonical)) {
                    return;
                }

                yield* unconsolidateCanonical(canonical);
            },
            effect => Db.transaction(effect)
        );

        const tryUnconsolidateTransferPairs = Effect.fnUntraced(function* (ids: number[]) {
            if (!(yield* transactionRepository.areIndependentTransferPairs(ids))) {
                return false;
            }

            yield* Effect.forEach(ids, id => transactionEntryRepository.moveBackToOriginalTransactions(id), { discard: true });
            yield* transactionConsolidationRepository.clearConsolidationParents(ids);
            yield* deleteCanonicals(ids);

            return true;
        });

        const unconsolidateAccountBatch = Effect.fnUntraced(
            function* (ids: number[]) {
                const mixedBatchSize = 5;
                if (ids.length > mixedBatchSize && (yield* tryUnconsolidateTransferPairs(ids))) {
                    return;
                }

                for (const group of Arr.chunksOf(ids, mixedBatchSize)) {
                    if (group.length === 1 || !(yield* tryUnconsolidateTransferPairs(group))) {
                        yield* Effect.forEach(group, unconsolidateById, { discard: true });
                    }
                }
            },
            effect => Db.transaction(effect)
        );

        const findMergesAround = Effect.fnUntraced(function* (source: TransactionEntityInterface | undefined) {
            const merges: TransactionEntityInterface[] = [];
            let parentId = source?.consolidationParentTransactionId;

            while (isDefined(parentId) && !merges.some(({ id }) => id === parentId)) {
                const merge = yield* transactionRepository.getByIdRaw(parentId);

                if (isDefined(merge)) {
                    merges.push(merge);
                }
                parentId = merge?.consolidationParentTransactionId;
            }

            return merges;
        });

        return {
            returnEntries,
            unconsolidateById,
            detachSourceById: Effect.fn('UnconsolidationService.detachSourceById')(
                function* (sourceId: number) {
                    const source = yield* transactionRepository.getByIdRaw(sourceId);
                    const merges = yield* findMergesAround(source);
                    const [merge, outerMerge] = merges;

                    if (!isNotEmptyArray(merges)) {
                        return [];
                    }

                    const { affectedAccountIds } = yield* collectBatchImpact(merges.map(({ id }) => id));
                    const [{ entries }] = yield* transactionRepository.findByIdsWithRefundConsolidationHistory([merge.id]);
                    const movedEntries = entries.filter(entry => isDefined(entry.originalTransactionId));
                    const sourceEntries = movedEntries.filter(entry => entry.originalTransactionId === sourceId);
                    const isLastSource = sourceEntries.length === movedEntries.length;

                    if (
                        isDefined(source?.consolidationType) ||
                        !SEPARATE_SOURCE_TYPES.has(merge.consolidationType) ||
                        (isLastSource && !isDefined(outerMerge))
                    ) {
                        yield* Effect.forEach(merges.toReversed(), ({ id }) => unconsolidateById(id), { discard: true });

                        return affectedAccountIds;
                    }

                    if (isLastSource && merge.consolidationType === TransactionConsolidationTypeEnum.MANUAL_EXPENSE_DUPLICATE) {
                        yield* restoreManualExpenseDuplicateUserData(merge.id, outerMerge.id);
                    }

                    yield* debtEventRepository.moveByTransactionEntryIds(
                        sourceEntries.map(entry => entry.id),
                        sourceId
                    );
                    yield* Effect.forEach(
                        sourceEntries,
                        entry => transactionEntryRepository.updateById(entry.id, { transactionId: sourceId, originalTransactionId: null }),
                        { discard: true }
                    );
                    yield* transactionConsolidationRepository.detachFromConsolidation([sourceId]);

                    if (isLastSource) {
                        yield* transactionConsolidationRepository.setConsolidationType(merge.id, null);
                    }

                    return affectedAccountIds;
                },
                effect => Db.transaction(effect)
            ),
            collectAffectedAccountIds: Effect.fn('UnconsolidationService.collectAffectedAccountIds')(function* (
                canonicalIds: readonly number[]
            ) {
                const { affectedAccountIds } = yield* collectBatchImpact(canonicalIds);

                return affectedAccountIds;
            }),
            unconsolidateAllNested: Effect.fn('UnconsolidationService.unconsolidateAllNested')(function* <E>(
                fetchCanonicals: Effect.Effect<readonly Pick<TransactionEntityInterface, 'id'>[], E, Db>,
                excludedRestoredAccountId?: number
            ) {
                const isAccountRemoval = isDefined(excludedRestoredAccountId);
                const seenIds = new Set<number>();
                const affectedAccountIds = new Set<number>();
                const restoredTransactionIds = new Set<number>();
                let canonicals = yield* fetchCanonicals;

                while (isNotEmptyArray(canonicals)) {
                    const ids = canonicals.map(canonical => canonical.id);
                    const impact = yield* collectBatchImpact(ids, excludedRestoredAccountId);

                    for (const accountId of impact.affectedAccountIds) {
                        affectedAccountIds.add(accountId);
                    }

                    for (const transactionId of impact.restoredTransactionIds) {
                        restoredTransactionIds.add(transactionId);
                    }

                    for (const id of ids) {
                        seenIds.add(id);
                    }

                    const batches = Arr.chunksOf(ids, yieldBatchSize);
                    for (const [index, batch] of batches.entries()) {
                        if (isAccountRemoval) {
                            yield* unconsolidateAccountBatch(batch);
                        } else {
                            yield* Effect.forEach(batch, unconsolidateById, { discard: true });
                        }

                        if (index + 1 < batches.length) {
                            yield* YIELD_TO_UI;
                        }
                    }

                    canonicals = (yield* fetchCanonicals).filter(canonical => !seenIds.has(canonical.id));
                }

                return {
                    affectedAccountIds: [...affectedAccountIds],
                    restoredTransactionIds: [...restoredTransactionIds]
                } satisfies UnconsolidateNestedResultInterface;
            }),
            revertByUser: Effect.fn('UnconsolidationService.revertByUser')(
                function* (transactionId: number) {
                    const canonical = yield* transactionRepository.getByIdRaw(transactionId);

                    if (!isDefined(canonical) || !isActiveCanonical(canonical)) {
                        return;
                    }

                    if (canonical.consolidationType === TransactionConsolidationTypeEnum.REFUND) {
                        yield* transactionConsolidationRepository.disableRefundAutoPairingForChildren(canonical.id);
                    } else {
                        const isKept = yield* isRetained(canonical);

                        yield* transactionRejectedGroupRepository.rejectConsolidationGroup(canonical.id, isKept);
                    }

                    yield* unconsolidateCanonical(canonical);
                },
                effect => Db.transaction(effect)
            )
        };
    })
}) {
    static readonly layer = Layer.effect(UnconsolidationService, UnconsolidationService.make).pipe(
        Layer.provide([
            TransactionEntryRepository.layer,
            TransactionReceiptRepository.layer,
            TransactionRepository.layer,
            TransactionConsolidationRepository.layer,
            TransactionTagsRepository.layer,
            MccCategoryRepository.layer,
            SettingsRepository.layer,
            DebtEventRepository.layer,
            TransactionRejectedGroupRepository.layer
        ])
    );
}
