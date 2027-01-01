import {
    CategorySourceEnum,
    Db,
    isPreExistingCanonical,
    TransactionConsolidationTypeEnum,
    TransactionEntryKindEnum,
    TransactionEntryRepository,
    TransactionEntryTypeEnum,
    TransactionRepository,
    TransactionConsolidationRepository,
    TransactionTagsRepository,
    TransactionTypeEnum,
    deriveConsolidationSyncId
} from '@budgie/contracts';
import * as Context from 'effect/Context';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { isDefined, isEmptyArray, isNotEmptyArray, isNotEmptyString, isPositiveNumber } from '@rnw-community/shared';

import { P2pFiatDirectionEnum } from '../../auto/enum/p2p-fiat-direction.enum';
import { ConsolidationCandidateRepository } from '../../query/repository/consolidation-candidate.repository';
import { consolidationCopySourceTransactionTags } from '../../shared/utils/consolidation-copy-source-transaction-tags.util';

import type { P2pFiatTransferCandidateInterface } from '../../auto/interface/p2p-fiat-transfer-candidate.interface';
import type { FeeEntrySourceInterface } from '../../query/interface/fee-entry-source.interface';
import type { CanonicalTransferInputInterface } from '../interface/canonical-transfer-input.interface';
import type {
    AtmCashWithdrawalCandidateInterface,
    ExistingTransferIncomeDuplicateCandidateInterface,
    TransactionEntityInterface,
    TransactionEntryEntityInterface,
    TransactionWithEntriesEntityInterface
} from '@budgie/contracts';

export class ConsolidationMutationService extends Context.Service<ConsolidationMutationService>()(
    '@budgie/consolidation/ConsolidationMutationService',
    {
        make: Effect.gen(function* () {
            const transactionRepository = yield* TransactionRepository;
            const transactionConsolidationRepository = yield* TransactionConsolidationRepository;
            const transactionEntryRepository = yield* TransactionEntryRepository;
            const transactionTagsRepository = yield* TransactionTagsRepository;
            const consolidationCandidateRepository = yield* ConsolidationCandidateRepository;

            const isFeeEntry = (entry: TransactionEntryEntityInterface): boolean =>
                (entry.type === TransactionEntryTypeEnum.FEE || entry.categorySource === CategorySourceEnum.FEE) &&
                isPositiveNumber(entry.amount);

            const findFeeEntries = (
                accountIds: readonly number[],
                sourceTransactions: readonly TransactionWithEntriesEntityInterface[]
            ): TransactionEntryEntityInterface[] => {
                const accountIdSet = new Set(accountIds);

                return sourceTransactions
                    .flatMap(transaction => transaction.entries)
                    .filter(entry => accountIdSet.has(entry.accountId) && isFeeEntry(entry));
            };

            const collectDistinctAccountIds = (transactions: readonly TransactionWithEntriesEntityInterface[]): number[] => [
                ...new Set(transactions.flatMap(transaction => transaction.entries.map(entry => entry.accountId)))
            ];

            const buildCanonicalFeeEntry = (feeEntry: FeeEntrySourceInterface, canonicalTransactionId: number) => ({
                transactionId: canonicalTransactionId,
                accountId: feeEntry.accountId,
                categoryId: feeEntry.categoryId,
                categorySource: feeEntry.categorySource,
                mccCategoryId: feeEntry.mccCategoryId,
                type: TransactionEntryTypeEnum.FEE,
                amount: feeEntry.amount,
                externalId: null,
                exchangeRate: feeEntry.exchangeRate,
                baseInstrumentId: feeEntry.baseInstrumentId,
                baseExchangeRate: feeEntry.baseExchangeRate,
                baseAmount: feeEntry.baseAmount,
                toIban: null,
                originalTransactionId: null
            });

            const createCanonicalFeeEntries = (feeEntries: readonly FeeEntrySourceInterface[], canonicalTransactionId: number) =>
                transactionEntryRepository.bulkCreate(feeEntries.map(feeEntry => buildCanonicalFeeEntry(feeEntry, canonicalTransactionId)));

            const findUncategorizedSyncedEntry = Effect.fnUntraced(function* (syncedTransaction: TransactionWithEntriesEntityInterface) {
                const syncedTags = yield* transactionTagsRepository.findByTransactionId(syncedTransaction.id);

                if (isNotEmptyArray(syncedTags) || isNotEmptyString(syncedTransaction.comment)) {
                    return null;
                }

                return (
                    syncedTransaction.entries.find(
                        entry =>
                            entry.kind === TransactionEntryKindEnum.PRIMARY &&
                            entry.type !== TransactionEntryTypeEnum.FEE &&
                            ((!isDefined(entry.categoryId) && entry.categorySource === CategorySourceEnum.USER) ||
                                entry.categorySource === CategorySourceEnum.MCC_DEFAULT)
                    ) ?? null
                );
            });

            const findTransferComment = (sources: readonly TransactionWithEntriesEntityInterface[]): string =>
                sources.find(source => source.type === TransactionTypeEnum.TRANSFER && isNotEmptyString(source.comment))?.comment ?? '';

            const copyTransferUserData = Effect.fnUntraced(function* (
                sources: readonly TransactionWithEntriesEntityInterface[],
                canonical: Pick<TransactionEntityInterface, 'comment' | 'id'>
            ) {
                const transfers = sources.filter(source => source.type === TransactionTypeEnum.TRANSFER);
                const comment = findTransferComment(sources);

                yield* consolidationCopySourceTransactionTags(
                    transactionTagsRepository,
                    transfers.map(({ id }) => id),
                    canonical.id
                );

                if (isNotEmptyString(comment) && !isNotEmptyString(canonical.comment)) {
                    yield* transactionRepository.updateById(canonical.id, { comment });
                }
            });

            const deriveCanonicalSyncId = Effect.fnUntraced(function* (
                sourceTransactionIds: readonly number[],
                sources: readonly TransactionWithEntriesEntityInterface[]
            ) {
                const sourceSyncIds = sources.map(source => source.syncId).filter(isDefined);

                if (sourceSyncIds.length !== sourceTransactionIds.length) {
                    return null;
                }

                const syncId = deriveConsolidationSyncId(sourceSyncIds);
                const claimed = yield* transactionRepository.findClaimedPersonalSyncIds([syncId]);

                return claimed.has(syncId) ? null : syncId;
            });

            const createCanonicalTransfer = Effect.fn('ConsolidationMutationService.createCanonicalTransfer')(function* (
                input: CanonicalTransferInputInterface,
                sourceTransactionIds: readonly number[],
                sourceTransactions?: readonly TransactionWithEntriesEntityInterface[]
            ) {
                const sources = sourceTransactions ?? (yield* transactionRepository.findByIds([...sourceTransactionIds]));
                const syncId = yield* deriveCanonicalSyncId(sourceTransactionIds, sources);
                const canonicalTransaction = yield* transactionRepository.create({
                    ...(isDefined(syncId) && { syncId }),
                    type: TransactionTypeEnum.TRANSFER,
                    title: input.title,
                    externalId: null,
                    operatedAt: DateTime.toDateUtc(DateTime.makeUnsafe(input.operatedAt * 1000)),
                    comment: findTransferComment(sources),
                    toAccountId: input.toAccountId,
                    fromAccountId: input.fromAccountId,
                    exchangeRate: input.exchangeRate,
                    externalSource: null,
                    needsEmbedding: false,
                    consolidationType: input.consolidationType,
                    consolidationParentTransactionId: null,
                    updatedBy: null
                });

                yield* transactionEntryRepository.bulkCreate([
                    {
                        transactionId: canonicalTransaction.id,
                        accountId: input.fromAccountId,
                        categoryId: null,
                        mccCategoryId: null,
                        type: TransactionEntryTypeEnum.CREDIT,
                        amount: input.fromAmount,
                        externalId: null,
                        exchangeRate: input.fromEntryExchangeRate,
                        toIban: input.fromEntryToIban,
                        originalTransactionId: null
                    },
                    {
                        transactionId: canonicalTransaction.id,
                        accountId: input.toAccountId,
                        categoryId: null,
                        mccCategoryId: null,
                        type: TransactionEntryTypeEnum.DEBIT,
                        amount: input.toAmount,
                        externalId: null,
                        exchangeRate: input.toEntryExchangeRate,
                        toIban: null,
                        originalTransactionId: null
                    }
                ]);
                yield* copyTransferUserData(sources, canonicalTransaction);

                return canonicalTransaction;
            });

            const buildFeeEntryKey = (entry: Pick<TransactionEntryEntityInterface, 'accountId' | 'amount'>): string =>
                `${entry.accountId}:${entry.amount}`;

            const createMissingTransferFeeEntries = Effect.fn('ConsolidationMutationService.createMissingTransferFeeEntries')(function* (
                targetEntries: readonly TransactionEntryEntityInterface[],
                sourceTransactions: readonly TransactionWithEntriesEntityInterface[],
                canonicalTransactionId: number,
                candidateAccountIds?: readonly number[]
            ) {
                const existingFeeCounts = new Map<string, number>();

                for (const entry of targetEntries) {
                    if (!isDefined(entry.originalTransactionId) && isFeeEntry(entry)) {
                        const feeKey = buildFeeEntryKey(entry);

                        existingFeeCounts.set(feeKey, (existingFeeCounts.get(feeKey) ?? 0) + 1);
                    }
                }

                const candidateFeeEntries = findFeeEntries(
                    candidateAccountIds ?? collectDistinctAccountIds(sourceTransactions),
                    sourceTransactions
                );
                const missingFeeEntries: TransactionEntryEntityInterface[] = [];

                for (const feeEntry of candidateFeeEntries) {
                    const feeKey = buildFeeEntryKey(feeEntry);
                    const remainingExistingCount = existingFeeCounts.get(feeKey) ?? 0;

                    if (isPositiveNumber(remainingExistingCount)) {
                        existingFeeCounts.set(feeKey, remainingExistingCount - 1);
                    } else {
                        missingFeeEntries.push(feeEntry);
                    }
                }

                if (isEmptyArray(missingFeeEntries)) {
                    return;
                }

                yield* createCanonicalFeeEntries(missingFeeEntries, canonicalTransactionId);
            });

            const deleteReplacedFeeEntries = Effect.fn('ConsolidationMutationService.deleteReplacedFeeEntries')(function* (
                canonicalTransactionId: number | null
            ) {
                const replacedFeeEntries = yield* consolidationCandidateRepository.findReplacedTransferFeeEntries(canonicalTransactionId);

                if (isNotEmptyArray(replacedFeeEntries)) {
                    yield* transactionEntryRepository.deleteLiveByIds(replacedFeeEntries.map(({ id }) => id));
                }
            });

            const moveSourcesToCanonical = Effect.fn('ConsolidationMutationService.moveSourcesToCanonical')(function* (
                sourceTransactionIds: number[],
                canonicalTransactionId: number
            ) {
                yield* transactionEntryRepository.moveToConsolidatedTransaction(sourceTransactionIds, canonicalTransactionId);
                yield* transactionConsolidationRepository.setConsolidationParent(sourceTransactionIds, canonicalTransactionId);
                yield* deleteReplacedFeeEntries(canonicalTransactionId);
            });

            const createCanonicalTransferWithFeesAndMove = Effect.fn('ConsolidationMutationService.createCanonicalTransferWithFeesAndMove')(
                function* (
                    input: CanonicalTransferInputInterface,
                    sourceTransactionIds: number[],
                    sourceTransactions: readonly TransactionWithEntriesEntityInterface[]
                ) {
                    const canonicalTransaction = yield* createCanonicalTransfer(input, sourceTransactionIds, sourceTransactions);

                    yield* createMissingTransferFeeEntries([], sourceTransactions, canonicalTransaction.id);
                    yield* moveSourcesToCanonical(sourceTransactionIds, canonicalTransaction.id);

                    return canonicalTransaction;
                }
            );

            const attachToCanonical = Effect.fn('ConsolidationMutationService.attachToCanonical')(function* (
                canonical: TransactionWithEntriesEntityInterface,
                sources: readonly TransactionWithEntriesEntityInterface[],
                accountIds?: readonly number[]
            ) {
                yield* createMissingTransferFeeEntries(canonical.entries, sources, canonical.id, accountIds);
                yield* copyTransferUserData(sources, canonical);
                yield* moveSourcesToCanonical(
                    sources.map(({ id }) => id),
                    canonical.id
                );
            });

            return {
                createCanonicalTransfer,
                createCanonicalTransferWithFeesAndMove,
                createAtmCashWithdrawalFeeEntry: Effect.fn('ConsolidationMutationService.createAtmCashWithdrawalFeeEntry')(function* (
                    candidate: AtmCashWithdrawalCandidateInterface,
                    sourceTransactions: TransactionWithEntriesEntityInterface[],
                    canonicalTransactionId: number
                ) {
                    const feeEntries = findFeeEntries([candidate.sourceAccountId], sourceTransactions);

                    if (isEmptyArray(feeEntries)) {
                        return;
                    }

                    yield* createCanonicalFeeEntries(feeEntries, canonicalTransactionId);
                }),
                createTransferPairFeeEntries: Effect.fn('ConsolidationMutationService.createTransferPairFeeEntries')(function* (
                    accountIds: number[],
                    sourceTransactions: TransactionWithEntriesEntityInterface[],
                    canonicalTransactionId: number
                ) {
                    const feeEntries = findFeeEntries(accountIds, sourceTransactions);

                    if (isEmptyArray(feeEntries)) {
                        return;
                    }

                    yield* createCanonicalFeeEntries(feeEntries, canonicalTransactionId);
                }),
                createMissingTransferFeeEntries,
                repairTransferFees: Effect.fn('ConsolidationMutationService.repairTransferFees')(
                    function* (missingFeeEntries: readonly FeeEntrySourceInterface[]) {
                        yield* deleteReplacedFeeEntries(null);

                        if (isNotEmptyArray(missingFeeEntries)) {
                            yield* transactionEntryRepository.bulkCreate(
                                missingFeeEntries.map(feeEntry => buildCanonicalFeeEntry(feeEntry, feeEntry.transactionId))
                            );
                        }
                    },
                    effect => Db.transaction(effect)
                ),
                createP2pFiatTransferFeeEntries: Effect.fn('ConsolidationMutationService.createP2pFiatTransferFeeEntries')(function* (
                    candidate: P2pFiatTransferCandidateInterface,
                    sourceTransactions: TransactionWithEntriesEntityInterface[],
                    canonicalTransactionId: number
                ) {
                    const bankAccountId =
                        candidate.direction === P2pFiatDirectionEnum.BUY ? candidate.fromAccountId : candidate.toAccountId;
                    const feeEntries = findFeeEntries([bankAccountId], sourceTransactions).filter(entry =>
                        candidate.bankTransactionIds.includes(entry.transactionId)
                    );

                    if (isEmptyArray(feeEntries)) {
                        return;
                    }

                    yield* createCanonicalFeeEntries(feeEntries, canonicalTransactionId);
                }),
                moveSourcesToCanonical,
                attachToCanonical,
                mergeDuplicatesIntoTransfer: Effect.fn('ConsolidationMutationService.mergeDuplicatesIntoTransfer')(function* (
                    candidate: Pick<
                        ExistingTransferIncomeDuplicateCandidateInterface,
                        'amount' | 'duplicateTransactionTitle' | 'exchangeRate' | 'sourceAccountId' | 'sourceAmount' | 'targetAccountId'
                    >,
                    existingTransfer: TransactionWithEntriesEntityInterface,
                    duplicates: readonly TransactionWithEntriesEntityInterface[]
                ) {
                    if (isDefined(existingTransfer.consolidationType) && !isPreExistingCanonical(existingTransfer)) {
                        yield* attachToCanonical(existingTransfer, duplicates);

                        return;
                    }

                    yield* createCanonicalTransferWithFeesAndMove(
                        {
                            title: isNotEmptyString(existingTransfer.title)
                                ? existingTransfer.title
                                : (candidate.duplicateTransactionTitle ?? ''),
                            operatedAt: Math.floor(existingTransfer.operatedAt.getTime() / 1000),
                            fromAccountId: candidate.sourceAccountId,
                            toAccountId: candidate.targetAccountId,
                            fromAmount: candidate.sourceAmount,
                            toAmount: candidate.amount,
                            exchangeRate: candidate.exchangeRate,
                            consolidationType: TransactionConsolidationTypeEnum.TRANSFER_PAIR,
                            fromEntryExchangeRate: candidate.exchangeRate,
                            toEntryExchangeRate: 1,
                            fromEntryToIban:
                                existingTransfer.entries.find(entry => entry.accountId === candidate.sourceAccountId)?.toIban ?? null
                        },
                        [existingTransfer.id, ...duplicates.map(({ id }) => id)],
                        [existingTransfer, ...duplicates]
                    );
                }),
                copyManualExpenseDuplicateUserData: Effect.fn('ConsolidationMutationService.copyManualExpenseDuplicateUserData')(function* (
                    syncedTransaction: TransactionWithEntriesEntityInterface,
                    manualTransaction: TransactionWithEntriesEntityInterface
                ) {
                    const syncedEntry = yield* findUncategorizedSyncedEntry(syncedTransaction);

                    if (!isDefined(syncedEntry)) {
                        return;
                    }

                    const manualPrimaryEntry = manualTransaction.entries.find(
                        entry => entry.kind === TransactionEntryKindEnum.PRIMARY && entry.type !== TransactionEntryTypeEnum.FEE
                    );

                    if (isDefined(manualPrimaryEntry?.categoryId)) {
                        yield* transactionEntryRepository.updateById(syncedEntry.id, {
                            categoryId: manualPrimaryEntry.categoryId,
                            categorySource: CategorySourceEnum.MANUAL_EXPENSE_DUPLICATE
                        });
                    }

                    yield* consolidationCopySourceTransactionTags(transactionTagsRepository, [manualTransaction.id], syncedTransaction.id);

                    if (isNotEmptyString(manualTransaction.comment)) {
                        yield* transactionRepository.updateById(syncedTransaction.id, {
                            comment: manualTransaction.comment
                        });
                    }
                }),
                copySourceTags: Effect.fn('ConsolidationMutationService.copySourceTags')(function* (
                    sourceTransactionIds: number[],
                    canonicalTransactionId: number
                ) {
                    yield* consolidationCopySourceTransactionTags(transactionTagsRepository, sourceTransactionIds, canonicalTransactionId);
                })
            };
        })
    }
) {
    static readonly layer = Layer.effect(ConsolidationMutationService, ConsolidationMutationService.make).pipe(
        Layer.provide([
            TransactionRepository.layer,
            TransactionConsolidationRepository.layer,
            TransactionEntryRepository.layer,
            TransactionTagsRepository.layer,
            ConsolidationCandidateRepository.layer
        ])
    );
}
