import { UnconsolidationService } from '@budgie/consolidation';
import {
    Db,
    TransactionConsolidationRepository,
    TransactionConsolidationTypeEnum,
    TransactionEntryRepository,
    TransactionRepository,
    TransactionTypeEnum,
    isTransactionEntryUnchanged
} from '@budgie/contracts';
import * as Arr from 'effect/Array';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Equal from 'effect/Equal';
import * as Layer from 'effect/Layer';
import * as Struct from 'effect/Struct';

import { isDefined, isNotEmptyArray, isNotEmptyString } from '@rnw-community/shared';

import { processInputWithBatches } from '../../@generic/utils/process-input-with-batches.util';
import { AccountBalanceIncrementalService } from '../../account/service/account-balance-incremental.service';
import { TRANSACTION_BATCH_SIZE } from '../constant/transaction-batch-size.constant';
import { ImportedTransactionRefreshModeEnum } from '../enum/imported-transaction-refresh-mode.enum';
import { ImportedBatchPartitionInterface } from '../interface/imported-batch-partition.interface';
import { ImportedUpdateParamInterface } from '../interface/imported-update-param.interface';
import { getEntryAccountIds } from '../utils/get-entry-account-ids.util';
import { stampForDeferredEmbedding } from '../utils/stamp-for-deferred-embedding.util';

import { ImportedBatchNormalizerService } from './imported-batch-normalizer.service';
import { RefreshedImportedEntriesService } from './refreshed-imported-entries.service';
import { TransactionBatchCreateService } from './transaction-batch-create.service';
import { TransactionDebtSettlementService } from './transaction-debt-settlement.service';
import { TransactionDepositSafetyService } from './transaction-deposit-safety.service';

import type { ImportedBatchPreparationInterface } from '../interface/imported-batch-preparation.interface';
import type { ImportedEntryReplacementInterface } from '../interface/imported-entry-replacement.interface';
import type { ImportedUpsertResultInterface } from '../interface/imported-upsert-result.interface';
import type { TransactionImportOptionsInterface } from '../interface/transaction-import-options.interface';
import type {
    TransactionCreateInputInterface,
    TransactionEntityInterface,
    TransactionUpdateInputInterface,
    TransactionWithEntriesEntityInterface
} from '@budgie/contracts';

export class TransactionImportService extends Context.Service<TransactionImportService>()('@budgie/ledger/TransactionImportService', {
    make: Effect.gen(function* () {
        const transactionEntryRepository = yield* TransactionEntryRepository;
        const transactionRepository = yield* TransactionRepository;
        const transactionConsolidationRepository = yield* TransactionConsolidationRepository;
        const unconsolidationService = yield* UnconsolidationService;
        const accountBalanceIncrementalService = yield* AccountBalanceIncrementalService;
        const importedBatchNormalizerService = yield* ImportedBatchNormalizerService;
        const refreshedImportedEntriesService = yield* RefreshedImportedEntriesService;
        const transactionBatchCreateService = yield* TransactionBatchCreateService;
        const transactionDepositSafetyService = yield* TransactionDepositSafetyService;
        const transactionDebtSettlementService = yield* TransactionDebtSettlementService;

        const mapExternalIdAlias = (
            input: TransactionCreateInputInterface,
            importExternalIdMap: Map<string, number>,
            unclaimedTransactionIdMap: Map<string, number>
        ): void => {
            const { externalId } = input;

            if (!isDefined(externalId)) {
                return;
            }

            const externalIdAlias = input.externalIdAliases?.find(item => unclaimedTransactionIdMap.has(item));

            if (!isDefined(externalIdAlias)) {
                return;
            }

            const transactionId = unclaimedTransactionIdMap.get(externalIdAlias);

            if (isDefined(transactionId)) {
                importExternalIdMap.set(externalId, transactionId);
                unclaimedTransactionIdMap.delete(externalIdAlias);
            }
        };

        const buildImportExternalIdMap = (
            inputs: readonly TransactionCreateInputInterface[],
            existingTransactionIdMap: Map<string, number>
        ): Map<string, number> => {
            const importExternalIdMap = new Map(existingTransactionIdMap);
            const unclaimedTransactionIdMap = new Map(existingTransactionIdMap);

            for (const input of inputs) {
                const { externalId } = input;
                const shouldCheckExternalIdAliases = isDefined(externalId) && !importExternalIdMap.has(externalId);

                if (shouldCheckExternalIdAliases) {
                    mapExternalIdAlias(input, importExternalIdMap, unclaimedTransactionIdMap);
                }
            }

            return importExternalIdMap;
        };

        const buildImportedUpdateParam = (
            input: TransactionCreateInputInterface,
            existingTransactionIdMap: Map<string, number>
        ): ImportedUpdateParamInterface | null => {
            const { externalId } = input;

            if (!isDefined(externalId)) {
                return null;
            }

            const transactionId = existingTransactionIdMap.get(externalId);

            if (!isDefined(transactionId)) {
                return null;
            }

            return { transactionId, input };
        };

        const partitionImportedBatch = (
            batch: TransactionCreateInputInterface[],
            existingTransactionIdMap: Map<string, number>
        ): ImportedBatchPartitionInterface => {
            const newInputs: TransactionCreateInputInterface[] = [];
            const updateParams: ImportedUpdateParamInterface[] = [];
            const resultsOrder: Array<{ kind: 'create' | 'update'; index: number }> = [];

            for (const input of batch) {
                const importedUpdateParam = buildImportedUpdateParam(input, existingTransactionIdMap);

                if (isDefined(importedUpdateParam)) {
                    resultsOrder.push({ kind: 'update', index: updateParams.length });
                    updateParams.push(importedUpdateParam);
                } else {
                    resultsOrder.push({ kind: 'create', index: newInputs.length });
                    newInputs.push(input);
                }
            }

            return { newInputs, updateParams, resultsOrder };
        };

        const prepareImportedInputs = (
            inputs: TransactionCreateInputInterface[],
            existingTransactionIdMap: Map<string, number>
        ): ImportedBatchPreparationInterface => {
            const transactionInputs = importedBatchNormalizerService.normalize(inputs);
            const externalIdMap = buildImportExternalIdMap(transactionInputs, existingTransactionIdMap);

            return { externalIdMap, transactionInputs };
        };

        const getTransactionsMap = Effect.fnUntraced(function* (transactionIds: number[]) {
            const transactions = yield* transactionRepository.findByIds(transactionIds);

            return new Map(
                transactions.map((transaction): [number, TransactionWithEntriesEntityInterface] => [transaction.id, transaction])
            );
        });

        const getConsolidationParentsMap = (
            existingTransactions: readonly TransactionWithEntriesEntityInterface[],
            liveEntryTransactionIds: ReadonlySet<number>
        ) =>
            getTransactionsMap(
                existingTransactions
                    .filter(transaction => !liveEntryTransactionIds.has(transaction.id))
                    .map(transaction => transaction.consolidationParentTransactionId)
                    .filter(isDefined)
            );

        const resolveRefreshMode = (
            existingTransaction: TransactionWithEntriesEntityInterface,
            importFingerprint: string,
            liveEntryTransactionIds: ReadonlySet<number>,
            consolidationParentsMap: Map<number, TransactionWithEntriesEntityInterface>
        ): ImportedTransactionRefreshModeEnum => {
            const { consolidationParentTransactionId, consolidationType } = existingTransaction;

            if (!liveEntryTransactionIds.has(existingTransaction.id)) {
                const isRefundSource =
                    isDefined(consolidationParentTransactionId) &&
                    consolidationParentsMap.get(consolidationParentTransactionId)?.consolidationType ===
                        TransactionConsolidationTypeEnum.REFUND;

                return !isDefined(consolidationParentTransactionId) || isRefundSource
                    ? ImportedTransactionRefreshModeEnum.REFILL
                    : ImportedTransactionRefreshModeEnum.KEEP_APP_VALUES;
            }

            const isBankChange =
                isDefined(existingTransaction.importFingerprint) && existingTransaction.importFingerprint !== importFingerprint;
            const isConsolidated = isDefined(consolidationType) || isDefined(consolidationParentTransactionId);

            return isBankChange && !isConsolidated && existingTransaction.type !== TransactionTypeEnum.TRANSFER
                ? ImportedTransactionRefreshModeEnum.APPLY_BANK_CHANGE
                : ImportedTransactionRefreshModeEnum.KEEP_APP_VALUES;
        };

        const detachFromStaleRefund = Effect.fnUntraced(function* (consolidationParentId: number, sourceTransactionIds: number[]) {
            if (yield* transactionEntryRepository.hasMovedSourceEntries([consolidationParentId])) {
                yield* transactionConsolidationRepository.detachFromConsolidation(sourceTransactionIds);

                return;
            }

            yield* unconsolidationService.unconsolidateById(consolidationParentId);
        });

        const detachRefilledSources = Effect.fnUntraced(function* (refilledTransactions: readonly TransactionEntityInterface[]) {
            const sourcesByParentId = Arr.groupBy(
                refilledTransactions.filter(transaction => isDefined(transaction.consolidationParentTransactionId)),
                transaction => String(transaction.consolidationParentTransactionId)
            );

            yield* Effect.forEach(Object.entries(sourcesByParentId), ([consolidationParentId, sources]) =>
                detachFromStaleRefund(
                    Number(consolidationParentId),
                    sources.map(source => source.id)
                )
            );
        });

        const buildImportedRowUpdate = (
            input: TransactionCreateInputInterface,
            existingTransaction: TransactionWithEntriesEntityInterface,
            refreshMode: ImportedTransactionRefreshModeEnum
        ): TransactionUpdateInputInterface => {
            const importFingerprint = importedBatchNormalizerService.buildImportFingerprint(input);
            const shouldKeepAppValues = refreshMode === ImportedTransactionRefreshModeEnum.KEEP_APP_VALUES;

            return {
                title: input.title,
                comment: isNotEmptyString(existingTransaction.comment) ? existingTransaction.comment : input.comment,
                operatedAt: input.operatedAt,
                externalId: input.externalId,
                externalSource: input.externalSource,
                importFingerprint:
                    shouldKeepAppValues && isDefined(existingTransaction.importFingerprint)
                        ? existingTransaction.importFingerprint
                        : importFingerprint,
                ...(!shouldKeepAppValues && {
                    type: input.type,
                    fromAccountId: input.fromAccountId,
                    toAccountId: input.toAccountId,
                    exchangeRate: input.exchangeRate
                })
            };
        };

        const hasChangedEntries = ({ existingEntries, entries }: ImportedEntryReplacementInterface): boolean =>
            entries.length !== existingEntries.length ||
            entries.some((entry, index) => !isTransactionEntryUnchanged(existingEntries[index], entry));

        const updateStoredEntries = ({ existingEntries, entries }: ImportedEntryReplacementInterface) =>
            Effect.forEach(
                existingEntries,
                (existingEntry, index) =>
                    isTransactionEntryUnchanged(existingEntry, entries[index])
                        ? Effect.void
                        : transactionEntryRepository.updateById(existingEntry.id, entries[index]),
                { discard: true }
            );

        const replaceEntries = Effect.fnUntraced(function* (replacements: readonly ImportedEntryReplacementInterface[]) {
            if (!isNotEmptyArray(replacements)) {
                return;
            }

            yield* transactionEntryRepository.deleteLiveLedgerByTransactionIds(replacements.map(({ transactionId }) => transactionId));
            yield* transactionEntryRepository.bulkCreate(replacements.flatMap(({ entries }) => entries));
        });

        const hasDateCorrection = (
            input: TransactionCreateInputInterface,
            existingTransaction: TransactionWithEntriesEntityInterface,
            refreshMode: ImportedTransactionRefreshModeEnum
        ): boolean =>
            refreshMode === ImportedTransactionRefreshModeEnum.KEEP_APP_VALUES &&
            !isDefined(existingTransaction.consolidationType) &&
            !isDefined(existingTransaction.consolidationParentTransactionId) &&
            existingTransaction.operatedAt.getTime() !== input.operatedAt.getTime();

        const updateImportedTransactions = Effect.fnUntraced(function* (
            updateParams: readonly ImportedUpdateParamInterface[],
            refilledTransactions: TransactionEntityInterface[],
            rematchTransactions: TransactionEntityInterface[]
        ) {
            const latestInputs = new Map(updateParams.map(({ transactionId, input }) => [transactionId, input]));
            const existingTransactionsMap = yield* getTransactionsMap([...latestInputs.keys()]);
            const existingTransactions = [...existingTransactionsMap.values()];

            yield* transactionDepositSafetyService.assertNoDepositExpenseInputs(existingTransactions);

            const liveEntryTransactionIds = yield* transactionEntryRepository.findTransactionIdsWithLiveEntries([
                ...existingTransactionsMap.keys()
            ]);
            const consolidationParentsMap = yield* getConsolidationParentsMap(existingTransactions, liveEntryTransactionIds);
            const refreshes = [...latestInputs].flatMap(([transactionId, input]) => {
                const existingTransaction = existingTransactionsMap.get(transactionId);

                if (!isDefined(existingTransaction)) {
                    return [];
                }

                const refreshMode = resolveRefreshMode(
                    existingTransaction,
                    importedBatchNormalizerService.buildImportFingerprint(input),
                    liveEntryTransactionIds,
                    consolidationParentsMap
                );

                return [
                    {
                        input,
                        existingTransaction,
                        refreshMode,
                        shouldRebuild: refreshMode !== ImportedTransactionRefreshModeEnum.KEEP_APP_VALUES,
                        hasCorrectedDate: hasDateCorrection(input, existingTransaction, refreshMode)
                    }
                ];
            });

            yield* detachRefilledSources(
                refreshes
                    .filter(({ refreshMode }) => refreshMode === ImportedTransactionRefreshModeEnum.REFILL)
                    .map(({ existingTransaction }) => existingTransaction)
            );

            const entryReplacements = yield* refreshedImportedEntriesService.buildBatch(
                refreshes.map(({ input, existingTransaction, shouldRebuild, hasCorrectedDate }) => ({
                    shouldRebuild,
                    shouldRevalue: hasCorrectedDate && existingTransaction.type !== TransactionTypeEnum.TRANSFER,
                    transactionId: existingTransaction.id,
                    syncZone: existingTransaction.syncZone,
                    existingEntries: existingTransaction.entries,
                    input
                }))
            );
            const changedReplacements = entryReplacements.filter(hasChangedEntries);
            const changedEntryTransactionIds = new Set(changedReplacements.map(({ transactionId }) => transactionId));
            const updatedTransactions = yield* Effect.forEach(refreshes, ({ input, existingTransaction, refreshMode }) => {
                const rowUpdate = buildImportedRowUpdate(input, existingTransaction, refreshMode);
                const isUnchanged =
                    !changedEntryTransactionIds.has(existingTransaction.id) &&
                    Equal.equals(Struct.pick(existingTransaction, Struct.keys(rowUpdate)), rowUpdate);

                return isUnchanged
                    ? Effect.succeed<TransactionEntityInterface>(Struct.omit(existingTransaction, ['entries']))
                    : transactionRepository.updateById(existingTransaction.id, rowUpdate);
            });

            yield* replaceEntries(changedReplacements.filter(({ shouldRebuild }) => shouldRebuild));
            yield* Effect.forEach(
                changedReplacements.filter(({ shouldRebuild }) => !shouldRebuild),
                updateStoredEntries,
                { discard: true }
            );
            yield* transactionDebtSettlementService.resyncTransactions(
                refreshes
                    .filter(({ shouldRebuild, hasCorrectedDate }) => shouldRebuild || hasCorrectedDate)
                    .map(({ existingTransaction }) => existingTransaction.id)
            );

            refilledTransactions.push(
                ...updatedTransactions.filter(
                    (_transaction, index) => refreshes[index].refreshMode === ImportedTransactionRefreshModeEnum.REFILL
                )
            );
            rematchTransactions.push(
                ...updatedTransactions.filter(
                    (_transaction, index) =>
                        refreshes[index].hasCorrectedDate ||
                        refreshes[index].refreshMode === ImportedTransactionRefreshModeEnum.APPLY_BANK_CHANGE
                )
            );

            return new Map(updatedTransactions.map((transaction): [number, TransactionEntityInterface] => [transaction.id, transaction]));
        });

        const processImportedBatchInner = Effect.fnUntraced(function* (
            batch: TransactionCreateInputInterface[],
            existingTransactionIdMap: Map<string, number>,
            refilledTransactions: TransactionEntityInterface[],
            rematchTransactions: TransactionEntityInterface[]
        ) {
            const partition = partitionImportedBatch(batch, existingTransactionIdMap);

            yield* transactionDepositSafetyService.assertNoDepositExpenseInputs(partition.newInputs);

            const updatedTransactionsMap = yield* updateImportedTransactions(
                partition.updateParams,
                refilledTransactions,
                rematchTransactions
            );
            const createdTransactions = yield* transactionBatchCreateService.create(
                partition.newInputs.map(input => ({
                    ...input,
                    importFingerprint: importedBatchNormalizerService.buildImportFingerprint(input)
                }))
            );

            return partition.resultsOrder.flatMap(result => {
                if (result.kind === 'create') {
                    return [createdTransactions[result.index]];
                }

                const updatedTransaction = updatedTransactionsMap.get(partition.updateParams[result.index].transactionId);

                return isDefined(updatedTransaction) ? [updatedTransaction] : [];
            });
        });

        const bulkUpsertPreparedImported = Effect.fn('TransactionImportService.bulkUpsertPreparedImported')(
            function* (prepared: ImportedBatchPreparationInterface, options: TransactionImportOptionsInterface = {}) {
                const batchSize = options.batchSize ?? TRANSACTION_BATCH_SIZE;
                const shouldUpdateBalances = options.shouldUpdateBalances ?? true;
                const refilledTransactions: TransactionEntityInterface[] = [];
                const rematchTransactions: TransactionEntityInterface[] = [];

                if (!isNotEmptyArray(prepared.transactionInputs)) {
                    return { transactions: [], refilledTransactions, rematchTransactions } satisfies ImportedUpsertResultInterface;
                }

                const stampedInputs = stampForDeferredEmbedding(prepared.transactionInputs);

                const transactions = yield* processInputWithBatches(stampedInputs, batchSize, batch =>
                    processImportedBatchInner(batch, prepared.externalIdMap, refilledTransactions, rematchTransactions)
                );

                if (shouldUpdateBalances && isNotEmptyArray(transactions)) {
                    yield* accountBalanceIncrementalService.updateBalancesByAccountIds(getEntryAccountIds(stampedInputs));
                }

                return { transactions, refilledTransactions, rematchTransactions } satisfies ImportedUpsertResultInterface;
            },
            effect => Db.transaction(effect)
        );

        return {
            prepareImportedInputs,
            bulkUpsertPreparedImported
        };
    })
}) {
    static readonly layer = Layer.effect(TransactionImportService, TransactionImportService.make).pipe(
        Layer.provide([
            TransactionEntryRepository.layer,
            TransactionRepository.layer,
            TransactionConsolidationRepository.layer,
            UnconsolidationService.layer,
            AccountBalanceIncrementalService.layer,
            ImportedBatchNormalizerService.layer,
            RefreshedImportedEntriesService.layer,
            TransactionBatchCreateService.layer,
            TransactionDepositSafetyService.layer,
            TransactionDebtSettlementService.layer
        ])
    );
}
