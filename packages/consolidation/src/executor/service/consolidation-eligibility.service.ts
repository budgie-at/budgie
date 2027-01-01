import {
    TransactionEntryRepository,
    TransactionEntryTypeEnum,
    TransactionRejectedGroupRepository,
    TransactionRepository,
    TransactionTypeEnum,
    TransactionUpdatedByEnum
} from '@budgie/contracts';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { isDefined, isEmptyArray, isNotEmptyArray, isNotEmptyString } from '@rnw-community/shared';

import type { TransactionWithEntriesEntityInterface } from '@budgie/contracts';

export class ConsolidationEligibilityService extends Context.Service<ConsolidationEligibilityService>()(
    '@budgie/consolidation/ConsolidationEligibilityService',
    {
        make: Effect.gen(function* () {
            const transactionRepository = yield* TransactionRepository;
            const transactionEntryRepository = yield* TransactionEntryRepository;
            const transactionRejectedGroupRepository = yield* TransactionRejectedGroupRepository;

            const isEligibleLiveSource = (transaction: TransactionWithEntriesEntityInterface): boolean =>
                !isDefined(transaction.consolidationParentTransactionId) &&
                !isDefined(transaction.deletedAt) &&
                isNotEmptyArray(transaction.entries);

            const hasSameReceivedAmount = (
                sourceEntries: TransactionWithEntriesEntityInterface['entries'],
                transferEntries: TransactionWithEntriesEntityInterface['entries']
            ): boolean =>
                sourceEntries.some(({ accountId, amount }) =>
                    transferEntries.some(
                        entry => entry.type === TransactionEntryTypeEnum.DEBIT && entry.accountId === accountId && entry.amount === amount
                    )
                );

            const isHandEntered = ({ consolidationType, externalSource }: TransactionWithEntriesEntityInterface): boolean =>
                !isDefined(consolidationType) && !isDefined(externalSource);

            const isRuleConvertedExpenseWithOwnIncome = (
                { entries, externalId, updatedBy }: TransactionWithEntriesEntityInterface,
                sources: TransactionWithEntriesEntityInterface[]
            ): boolean => {
                const bankEntries = entries.filter(entry => entry.externalId === externalId);

                return (
                    updatedBy === TransactionUpdatedByEnum.RULE &&
                    isNotEmptyString(externalId) &&
                    isNotEmptyArray(bankEntries) &&
                    bankEntries.every(entry => entry.type === TransactionEntryTypeEnum.CREDIT) &&
                    sources.every(source => source.type === TransactionTypeEnum.INCOME && hasSameReceivedAmount(source.entries, entries))
                );
            };

            const findEligibleSourceTransactions = Effect.fn('ConsolidationEligibilityService.findEligibleSourceTransactions')(function* (
                sourceTransactionIds: number[],
                allowedMovedSourceTransactionIds: number[] = [],
                targetCanonicalTransactionIds: number[] = []
            ) {
                if (isEmptyArray(sourceTransactionIds)) {
                    return null;
                }

                const fresh = yield* transactionRepository.findByIds(sourceTransactionIds);

                if (fresh.length !== sourceTransactionIds.length) {
                    return null;
                }

                const movedEntryBlockedTransactionIds = sourceTransactionIds.filter(
                    transactionId => !allowedMovedSourceTransactionIds.includes(transactionId)
                );

                if (yield* transactionEntryRepository.hasMovedSourceEntries(movedEntryBlockedTransactionIds)) {
                    return null;
                }

                if (
                    fresh.every(isEligibleLiveSource) &&
                    !(yield* transactionRejectedGroupRepository.hasRejectedGroup([
                        ...sourceTransactionIds,
                        ...allowedMovedSourceTransactionIds,
                        ...targetCanonicalTransactionIds
                    ]))
                ) {
                    return fresh;
                }

                return null;
            });

            const findEligibleExistingTransferConsolidation = Effect.fn(
                'ConsolidationEligibilityService.findEligibleExistingTransferConsolidation'
            )(function* (sourceTransactionIds: number[], existingTransferId: number) {
                if (isEmptyArray(sourceTransactionIds)) {
                    return null;
                }

                const uniqueIds = [...new Set([...sourceTransactionIds, existingTransferId])];

                if (uniqueIds.length !== sourceTransactionIds.length + 1) {
                    return null;
                }

                const allTransactions = yield* transactionRepository.findByIds(uniqueIds);

                if (
                    allTransactions.length !== uniqueIds.length ||
                    (yield* transactionEntryRepository.hasMovedSourceEntries(sourceTransactionIds))
                ) {
                    return null;
                }

                const existingTransfer = allTransactions.find(transaction => transaction.id === existingTransferId);
                const sourceTransactions = allTransactions.filter(transaction => transaction.id !== existingTransferId);

                if (
                    !isDefined(existingTransfer) ||
                    (isDefined(existingTransfer.updatedBy) &&
                        !isHandEntered(existingTransfer) &&
                        (!isRuleConvertedExpenseWithOwnIncome(existingTransfer, sourceTransactions) ||
                            (yield* transactionRejectedGroupRepository.findIdsInRejectedGroups([existingTransferId])).has(
                                existingTransferId
                            ))) ||
                    !isEligibleLiveSource(existingTransfer) ||
                    !sourceTransactions.every(isEligibleLiveSource) ||
                    sourceTransactions.some(source => source.type === TransactionTypeEnum.TRANSFER && !isHandEntered(source)) ||
                    (yield* transactionRejectedGroupRepository.hasRejectedGroup(uniqueIds))
                ) {
                    return null;
                }

                return { existingTransfer, sourceTransactions };
            });

            const areCandidatesStillEligible = Effect.fn('ConsolidationEligibilityService.areCandidatesStillEligible')(function* (
                sourceTransactionIds: number[],
                allowedMovedSourceTransactionIds: number[] = [],
                targetCanonicalTransactionIds: number[] = []
            ) {
                const eligibleSourceTransactions = yield* findEligibleSourceTransactions(
                    sourceTransactionIds,
                    allowedMovedSourceTransactionIds,
                    targetCanonicalTransactionIds
                );

                return isDefined(eligibleSourceTransactions);
            });

            return {
                areCandidatesStillEligible,
                findEligibleSourceTransactions,
                findEligibleExistingTransferConsolidation
            };
        })
    }
) {
    static readonly layer = Layer.effect(ConsolidationEligibilityService, ConsolidationEligibilityService.make).pipe(
        Layer.provide([TransactionRepository.layer, TransactionEntryRepository.layer, TransactionRejectedGroupRepository.layer])
    );
}
