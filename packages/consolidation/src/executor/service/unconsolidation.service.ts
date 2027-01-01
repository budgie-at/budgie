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
    TransactionEntryKindEnum,
    TransactionEntryRepository,
    TransactionEntryTypeEnum,
    TransactionRepository,
    TransactionConsolidationRepository,
    TransactionTagsRepository,
    TransactionTypeEnum,
    YIELD_TO_UI
} from '@budgie/contracts';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { isDefined, isNotEmptyArray, isNotEmptyString } from '@rnw-community/shared';

import { ConsolidationMutationService } from './consolidation-mutation.service';

import type { UnconsolidateNestedResultInterface } from '../interface/unconsolidate-nested-result.interface';
import type { TransactionEntityInterface, TransactionEntryEntityInterface } from '@budgie/contracts';

const SEPARATE_SOURCE_TYPES: ReadonlySet<TransactionConsolidationTypeEnum | null> = new Set([
    TransactionConsolidationTypeEnum.REFUND,
    TransactionConsolidationTypeEnum.MANUAL_EXPENSE_DUPLICATE
]);

const DIRECT_TRANSFER_TYPES: ReadonlySet<TransactionConsolidationTypeEnum | null> = new Set([
    TransactionConsolidationTypeEnum.TRANSFER_PAIR,
    TransactionConsolidationTypeEnum.SAME_BANK_HINTED_FEE_TRANSFER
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
        const consolidationMutationService = yield* ConsolidationMutationService;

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

        const unconsolidateCanonical = Effect.fnUntraced(function* (canonical: TransactionEntityInterface) {
            if (canonical.consolidationType === TransactionConsolidationTypeEnum.MANUAL_EXPENSE_DUPLICATE) {
                yield* restoreManualExpenseDuplicateUserData(canonical.id);
            }

            const isKept = yield* isRetained(canonical);

            yield* returnEntries(canonical.id);
            yield* transactionConsolidationRepository.clearConsolidationParent(canonical.id);

            if (isKept) {
                yield* transactionConsolidationRepository.setConsolidationType(canonical.id, null);

                return;
            }

            yield* transactionTagsRepository.deleteByTransactionId(canonical.id);
            yield* transactionEntryRepository.deleteLedgerByTransactionId(canonical.id);
            yield* transactionRepository.deleteById(canonical.id);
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

        const findManualTransferMerge = Effect.fnUntraced(function* (canonical: TransactionEntityInterface) {
            if (!DIRECT_TRANSFER_TYPES.has(canonical.consolidationType)) {
                return null;
            }

            const [{ entries }] = yield* transactionRepository.findByIdsWithRefundConsolidationHistory([canonical.id]);
            const sources = yield* transactionRepository.findByIds([
                ...new Set(entries.map(entry => entry.originalTransactionId).filter(isDefined))
            ]);
            const idsOfType = (type: TransactionTypeEnum) => sources.filter(source => source.type === type).map(({ id }) => id);
            const transfers = sources.filter(source => source.type === TransactionTypeEnum.TRANSFER);
            const [transfer] = transfers;
            const expenseIds = idsOfType(TransactionTypeEnum.EXPENSE);
            const incomeIds = idsOfType(TransactionTypeEnum.INCOME);
            const isManualTransfer =
                transfers.length === 1 && !isDefined(transfer.externalSource) && !isDefined(transfer.consolidationType);

            return isManualTransfer && isNotEmptyArray(expenseIds) && isNotEmptyArray(incomeIds)
                ? { transferId: transfer.id, expenseIds, incomeIds }
                : null;
        });

        const mergeExpensesIntoManualTransfer = Effect.fnUntraced(function* (transferId: number, expenseIds: readonly number[]) {
            const sources = yield* transactionRepository.findByIds([transferId, ...expenseIds]);
            const transfer = sources.find(({ id }) => id === transferId);
            const findLeg = (type: TransactionEntryTypeEnum) =>
                transfer?.entries.find(entry => entry.type === type && entry.kind === TransactionEntryKindEnum.PRIMARY);
            const sourceLeg = findLeg(TransactionEntryTypeEnum.CREDIT);
            const targetLeg = findLeg(TransactionEntryTypeEnum.DEBIT);

            if (!isDefined(transfer) || !isDefined(sourceLeg) || !isDefined(targetLeg)) {
                return;
            }

            const expenses = sources.filter(({ id }) => id !== transferId);

            yield* consolidationMutationService.mergeDuplicatesIntoTransfer(
                {
                    duplicateTransactionTitle: expenses[0].title,
                    sourceAccountId: sourceLeg.accountId,
                    targetAccountId: targetLeg.accountId,
                    sourceAmount: sourceLeg.amount,
                    amount: targetLeg.amount,
                    exchangeRate: transfer.exchangeRate
                },
                transfer,
                expenses
            );
        });

        const separateIncomes = Effect.fnUntraced(function* (
            canonical: TransactionEntityInterface,
            { expenseIds, incomeIds, transferId }: NonNullable<Effect.Success<ReturnType<typeof findManualTransferMerge>>>
        ) {
            yield* unconsolidateCanonical(canonical);
            yield* Effect.forEach(
                incomeIds.flatMap(incomeId => [transferId, ...expenseIds].map(otherId => [incomeId, otherId])),
                pair => transactionRejectedGroupRepository.rejectTransactions(pair),
                { discard: true }
            );
            yield* mergeExpensesIntoManualTransfer(transferId, expenseIds);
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
                const seenIds = new Set<number>();
                const affectedAccountIds = new Set<number>();
                const restoredTransactionIds = new Set<number>();
                let canonicals = yield* fetchCanonicals;

                while (isNotEmptyArray(canonicals)) {
                    const impact = yield* collectBatchImpact(
                        canonicals.map(canonical => canonical.id),
                        excludedRestoredAccountId
                    );

                    for (const accountId of impact.affectedAccountIds) {
                        affectedAccountIds.add(accountId);
                    }

                    for (const transactionId of impact.restoredTransactionIds) {
                        restoredTransactionIds.add(transactionId);
                    }

                    for (const [index, canonical] of canonicals.entries()) {
                        seenIds.add(canonical.id);
                        yield* unconsolidateById(canonical.id);

                        if ((index + 1) % yieldBatchSize === 0 && index + 1 < canonicals.length) {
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
                        const manualTransferMerge = isKept ? null : yield* findManualTransferMerge(canonical);

                        if (isDefined(manualTransferMerge)) {
                            yield* separateIncomes(canonical, manualTransferMerge);

                            return;
                        }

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
            TransactionRejectedGroupRepository.layer,
            ConsolidationMutationService.layer
        ])
    );
}
