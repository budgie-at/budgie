import { EXISTING_TRANSFER_DUPLICATE_TIME_WINDOW_SECONDS, RemovedIncomeRepository, UnconsolidationService } from '@budgie/consolidation';
import {
    AccountRepository,
    Db,
    DebtEventRepository,
    ExternalSourceEnum,
    OWN_SYNC_ZONES,
    TransactionConsolidationTypeEnum,
    type TransactionCreateEntityInterface,
    type TransactionCreateInputInterface,
    type TransactionEntryEntityInterface,
    TransactionEntryRepository,
    TransactionRepository,
    TransactionTagsRepository,
    TransactionTypeEnum,
    type TransactionUpdateServiceInputInterface,
    TransactionUpdatedByEnum,
    type TransactionWithEntriesEntityInterface,
    TransactionYieldRepository,
    matchSavedRows
} from '@budgie/contracts';
import { EntryBaseValuationService } from '@budgie/market';
import { t } from '@lingui/core/macro';
import * as Arr from 'effect/Array';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Order from 'effect/Order';

import { isDefined, isNotEmptyArray, isPositiveNumber } from '@rnw-community/shared';

import { processInputWithBatches } from '../../@generic/utils/process-input-with-batches.util';
import { AccountBalanceIncrementalService } from '../../account/service/account-balance-incremental.service';
import { TRANSACTION_BATCH_SIZE } from '../constant/transaction-batch-size.constant';
import { getInputAccountIds } from '../utils/get-input-account-ids.util';
import { getTransactionFeeEntries } from '../utils/get-transaction-fee-entries.util';
import { hasIncompleteTransferEntries } from '../utils/has-incomplete-transfer-entries.util';
import { isSameLedgerEntry } from '../utils/is-same-ledger-entry.util';
import { stampForDeferredEmbedding } from '../utils/stamp-for-deferred-embedding.util';
import { transactionMapEntryInputToCreateEntity } from '../utils/transaction-map-entry-input-to-create-entity.util';
import { transactionMapTagIdsToCreateEntities } from '../utils/transaction-map-tag-ids-to-create-entities.util';

import { ImportedTransactionEntryUpdateService } from './imported-transaction-entry-update.service';
import { TransactionBatchCreateService } from './transaction-batch-create.service';
import { TransactionDebtSettlementService } from './transaction-debt-settlement.service';
import { TransactionDepositSafetyService } from './transaction-deposit-safety.service';

import type { UpsertTransactionEntriesAndTagsInputInterface } from '../interface/upsert-transaction-entries-and-tags-input.interface';

export class TransactionService extends Context.Service<TransactionService>()('@budgie/ledger/TransactionService', {
    make: Effect.gen(function* () {
        const accountRepository = yield* AccountRepository;
        const transactionEntryRepository = yield* TransactionEntryRepository;
        const transactionRepository = yield* TransactionRepository;
        const transactionTagsRepository = yield* TransactionTagsRepository;
        const accountBalanceIncrementalService = yield* AccountBalanceIncrementalService;
        const entryBaseValuationService = yield* EntryBaseValuationService;
        const importedTransactionEntryUpdateService = yield* ImportedTransactionEntryUpdateService;
        const transactionBatchCreateService = yield* TransactionBatchCreateService;
        const transactionDebtSettlementService = yield* TransactionDebtSettlementService;
        const debtEventRepository = yield* DebtEventRepository;
        const transactionDepositSafetyService = yield* TransactionDepositSafetyService;
        const unconsolidationService = yield* UnconsolidationService;
        const removedIncomeRepository = yield* RemovedIncomeRepository;
        const transactionYieldRepository = yield* TransactionYieldRepository;

        const resolveOperationMetadata = (
            entries: TransactionCreateInputInterface['entries'],
            existingEntries: readonly TransactionEntryEntityInterface[]
        ): TransactionCreateInputInterface['entries'] =>
            entries.map(entry => {
                const matchingEntries = existingEntries.filter(existingEntry => isSameLedgerEntry(existingEntry, entry));
                const [existingEntry] = matchingEntries;
                const hasOperationMetadata =
                    matchingEntries.length === 1 &&
                    isDefined(existingEntry.operationInstrumentId) &&
                    isDefined(existingEntry.operationAmount);

                return {
                    ...entry,
                    operationInstrumentId: hasOperationMetadata ? existingEntry.operationInstrumentId : null,
                    operationAmount: hasOperationMetadata ? existingEntry.operationAmount : null
                };
            });

        const upsertTransactionEntriesAndTags = Effect.fn('TransactionService.upsertTransactionEntriesAndTags')(function* ({
            transactionId,
            storedEntries,
            input,
            operatedAt,
            isConsolidated
        }: UpsertTransactionEntriesAndTagsInputInterface) {
            const valuations = yield* entryBaseValuationService.valueEntries(input.entries, operatedAt);
            const entries = matchSavedRows(
                storedEntries,
                input.entries.map(entry => transactionMapEntryInputToCreateEntity(entry, transactionId, valuations.get(entry))),
                ({ type, kind }) => `${type}|${kind}`
            );

            if (isConsolidated) {
                yield* transactionEntryRepository.deleteLedgerByTransactionId(transactionId, entries.keptIds);
            } else {
                yield* transactionEntryRepository.deleteByTransactionId(transactionId, entries.keptIds);
            }

            yield* Effect.forEach(entries.changed, ({ id, input: entry }) => transactionEntryRepository.updateById(id, entry), {
                discard: true
            });
            yield* transactionEntryRepository.bulkCreate(entries.added);

            const existingTags = yield* transactionTagsRepository.findByTransactionId(transactionId);
            const submittedTagIds = new Set(input.tagIds);
            const isTagSetUnchanged =
                submittedTagIds.size === existingTags.length && existingTags.every(tag => submittedTagIds.has(tag.tagId));

            const tags = matchSavedRows(
                existingTags.map(tag => ({ ...tag, id: tag.tagId })),
                transactionMapTagIdsToCreateEntities(
                    input,
                    transactionId,
                    new Map(isTagSetUnchanged ? existingTags.map(tag => [tag.tagId, tag.source]) : [])
                ),
                ({ tagId }) => `${tagId}`
            );

            yield* transactionTagsRepository.deleteByTransactionIdAndTagIds(
                transactionId,
                existingTags.map(({ tagId }) => tagId).filter(tagId => !tags.keptIds.includes(tagId))
            );
            yield* Effect.forEach(
                Arr.sortWith(tags.changed, ({ input }) => Number(input.isPrimary), Order.Number),
                ({ id, input: { isPrimary, source } }) =>
                    transactionTagsRepository.updateByTransactionIdAndTagId(transactionId, id, { isPrimary, source }),
                { discard: true }
            );
            yield* transactionTagsRepository.bulkCreate(tags.added);
        });

        const bulkCreate = Effect.fn('TransactionService.bulkCreate')(
            function* (inputs: TransactionCreateInputInterface[], batchSize: number = TRANSACTION_BATCH_SIZE) {
                if (!isNotEmptyArray(inputs)) {
                    return [];
                }

                const stampedInputs = stampForDeferredEmbedding(inputs);

                yield* transactionDepositSafetyService.assertNoDepositExpenseInputs(stampedInputs);

                const transactions = yield* processInputWithBatches(stampedInputs, batchSize, batch =>
                    transactionBatchCreateService.create(batch)
                );

                if (isNotEmptyArray(transactions)) {
                    yield* accountBalanceIncrementalService.updateBalancesByAccountIds(getInputAccountIds(inputs));
                }

                return transactions;
            },
            effect => Db.transaction(effect)
        );

        const updateBalancesForUnconsolidation = Effect.fnUntraced(function* (accountIds: number[]) {
            if (isNotEmptyArray(accountIds)) {
                yield* accountBalanceIncrementalService.updateBalancesByAccountIds(accountIds);

                return;
            }

            yield* accountBalanceIncrementalService.updateAllBalances(true);
        });

        const deleteTransaction = Effect.fn('TransactionService.deleteTransaction')(function* (
            id: number,
            shouldKeepTombstone: boolean,
            isUserSeparation: boolean
        ) {
            if (yield* transactionRepository.isForeignTransferLeg(id)) {
                return;
            }
            const mergeAccountIds = yield* unconsolidationService.detachSourceById(id);
            const transaction = yield* transactionRepository.getByIdWithEntries(id);
            if (isDefined(transaction?.consolidationType)) {
                const affectedAccountIds = yield* unconsolidationService.collectAffectedAccountIds([id]);

                if (isUserSeparation || transaction.consolidationType === TransactionConsolidationTypeEnum.REFUND) {
                    yield* unconsolidationService.revertByUser(id);
                } else {
                    yield* unconsolidationService.unconsolidateById(id);
                }

                yield* updateBalancesForUnconsolidation([...mergeAccountIds, ...affectedAccountIds]);

                return;
            }
            if (isUserSeparation) {
                yield* removedIncomeRepository.remember(id);
            }
            const debtEvent = yield* debtEventRepository.findByTransactionId(id);
            const accountIds = [
                ...mergeAccountIds,
                ...(transaction?.entries.map(entry => entry.accountId) ?? []),
                debtEvent?.debtAccountId
            ].filter(isDefined);
            if (shouldKeepTombstone && isDefined(transaction?.externalId)) {
                yield* debtEventRepository.deleteByTransactionId(id);
                yield* transactionRepository.archiveByIds([id]);
            } else {
                yield* transactionRepository.deleteById(id);
            }
            yield* transactionTagsRepository.deleteByTransactionId(id);
            yield* transactionEntryRepository.deleteByTransactionId(id);
            yield* accountBalanceIncrementalService.updateBalancesByAccountIds(accountIds);
        });

        const resolveIncomeMoveSeconds = (
            existing: TransactionWithEntriesEntityInterface | undefined,
            input: Pick<TransactionUpdateServiceInputInterface, 'operatedAt' | 'toAccountId' | 'type'>
        ): number => {
            if (existing?.type !== TransactionTypeEnum.INCOME || (input.type ?? existing.type) !== TransactionTypeEnum.INCOME) {
                return 0;
            }

            return (input.toAccountId ?? existing.toAccountId) === existing.toAccountId
                ? Math.abs((input.operatedAt ?? existing.operatedAt).getTime() - existing.operatedAt.getTime()) / 1000
                : Number.POSITIVE_INFINITY;
        };

        const findForUserEdit = Effect.fnUntraced(function* (id: number) {
            const existing = yield* transactionRepository.getByIdWithEntries(id);
            const isForeignLeg = isDefined(existing) && (yield* transactionRepository.isForeignTransferLeg(id));

            return { existing, foreignLeg: isForeignLeg ? existing : void 0 };
        });

        const assertTransferUpdateSafe = Effect.fnUntraced(function* (
            existing: TransactionWithEntriesEntityInterface,
            input: TransactionUpdateServiceInputInterface,
            originalEntries?: TransactionUpdateServiceInputInterface['entries']
        ) {
            const { type = existing.type, fromAccountId = existing.fromAccountId, toAccountId = existing.toAccountId, entries } = input;
            if (
                (isDefined(originalEntries) && hasIncompleteTransferEntries({ ...existing, entries: originalEntries })) ||
                hasIncompleteTransferEntries({ type, fromAccountId, toAccountId, entries }) ||
                (yield* transactionRepository.hasSoftDeletedLedgerEntry(existing.id))
            ) {
                return yield* Effect.die(new Error(t`Wrong or missing account`));
            }

            const storedEntries = isDefined(originalEntries)
                ? existing.entries
                : getTransactionFeeEntries(existing.entries).filter(
                      entry => entry.accountId !== existing.fromAccountId && entry.accountId !== existing.toAccountId
                  );
            const unmatched = [...(originalEntries ?? entries)];
            for (const stored of storedEntries) {
                const index = unmatched.findIndex(entry => isSameLedgerEntry(stored, entry));

                if (index === -1) {
                    return yield* Effect.die(new Error(t`Wrong or missing account`));
                }
                unmatched.splice(index, 1);
            }
            if (isDefined(originalEntries) && isNotEmptyArray(unmatched)) {
                return yield* Effect.die(new Error(t`Wrong or missing account`));
            }

            const existingEntryAccounts = new Set(existing.entries.map(entry => entry.accountId));
            const newAccountIds = [
                ...new Set([
                    ...(isDefined(fromAccountId) && fromAccountId !== existing.fromAccountId ? [fromAccountId] : []),
                    ...(isDefined(toAccountId) && toAccountId !== existing.toAccountId ? [toAccountId] : []),
                    ...entries.map(entry => entry.accountId).filter(accountId => !existingEntryAccounts.has(accountId))
                ])
            ];
            if (isNotEmptyArray(newAccountIds)) {
                const accounts = yield* accountRepository.findByIds(newAccountIds);
                if (accounts.length !== newAccountIds.length || accounts.some(account => !OWN_SYNC_ZONES.includes(account.syncZone))) {
                    return yield* Effect.die(new Error(t`Wrong or missing account`));
                }
            }
        });

        const resolveYieldPatch = Effect.fnUntraced(function* (
            existing: TransactionWithEntriesEntityInterface | undefined,
            input: Omit<TransactionUpdateServiceInputInterface, 'entries' | 'tagIds'>
        ) {
            const type = input.type ?? existing?.type ?? TransactionTypeEnum.EXPENSE;
            const landingAccountId =
                type === TransactionTypeEnum.INCOME
                    ? (input.toAccountId ?? existing?.toAccountId ?? null)
                    : (input.fromAccountId ?? existing?.fromAccountId ?? null);
            const sourceAccountId =
                'yieldSourceAccountId' in input ? (input.yieldSourceAccountId ?? null) : (existing?.yieldSourceAccountId ?? null);
            const isSourceInZone =
                !isDefined(sourceAccountId) ||
                !isDefined(landingAccountId) ||
                (yield* transactionYieldRepository.areAccountsInSameZone(sourceAccountId, landingAccountId));

            return {
                ...('yieldKind' in input && { yieldKind: input.yieldKind ?? null }),
                ...('yieldSourceAccountId' in input && { yieldSourceAccountId: input.yieldSourceAccountId ?? null }),
                ...(!isSourceInZone && { yieldSourceAccountId: null })
            };
        });

        return {
            bulkCreate,
            bulkUpdateImported: Effect.fn('TransactionService.bulkUpdateImported')(
                function* (inputs: TransactionCreateInputInterface[]) {
                    yield* importedTransactionEntryUpdateService.bulkUpdate(inputs);
                },
                effect => Db.transaction(effect)
            ),
            deleteById: (id: number) => Db.transaction(deleteTransaction(id, true, true)),
            deleteImportedDuplicateById: (id: number) => Db.transaction(deleteTransaction(id, true, false)),
            purgeById: (id: number) => Db.transaction(deleteTransaction(id, false, false)),
            unconsolidateById: Effect.fn('TransactionService.unconsolidateById')(
                function* (id: number) {
                    const affectedAccountIds = yield* unconsolidationService.collectAffectedAccountIds([id]);

                    yield* unconsolidationService.unconsolidateById(id);
                    yield* updateBalancesForUnconsolidation(affectedAccountIds);
                },
                effect => Db.transaction(effect)
            ),
            revertConsolidationByUser: Effect.fn('TransactionService.revertConsolidationByUser')(
                function* (id: number) {
                    const affectedAccountIds = yield* unconsolidationService.collectAffectedAccountIds([id]);

                    yield* unconsolidationService.revertByUser(id);
                    yield* updateBalancesForUnconsolidation(affectedAccountIds);
                },
                effect => Db.transaction(effect)
            ),
            findIdMapByExternalSource: (externalSource: ExternalSourceEnum, accountIds?: readonly number[]) =>
                transactionRepository.findIdMapByExternalSource(externalSource, accountIds),
            findKnownExternalIds: (externalSource: ExternalSourceEnum) =>
                Effect.all([
                    transactionRepository.findIdMapByExternalSource(externalSource),
                    Effect.map(transactionRepository.findDeletedExternalIdsByExternalSource(externalSource), ids => new Set(ids))
                ]),
            moveExternalEntryToAccount: Effect.fn('TransactionService.moveExternalEntryToAccount')(
                function* (transactionId: number, externalId: string, accountId: number, isIncome: boolean) {
                    const existingEntry = yield* transactionEntryRepository.findNonTransferByTransactionIdAndExternalId(
                        transactionId,
                        externalId
                    );
                    if (!isDefined(existingEntry) || existingEntry.accountId === accountId) {
                        return false;
                    }

                    yield* transactionEntryRepository.updateById(existingEntry.id, { accountId });
                    yield* transactionRepository.updateById(
                        existingEntry.originalTransactionId ?? existingEntry.transactionId,
                        isIncome ? { toAccountId: accountId } : { fromAccountId: accountId }
                    );
                    yield* accountBalanceIncrementalService.updateBalancesByAccountIds([existingEntry.accountId, accountId]);

                    return true;
                },
                effect => Db.transaction(effect)
            ),
            getEarliestTransactionTimeByAccountId: (accountId: number) =>
                transactionRepository.getTransactionTimeByAccountId(accountId, 'earliest'),
            createInternal: Effect.fn('TransactionService.createInternal')(
                function* (input: TransactionCreateInputInterface) {
                    const [transaction] = yield* bulkCreate([input]);

                    return transaction;
                },
                effect => Db.transaction(effect)
            ),
            updateYield: Effect.fn('TransactionService.updateYield')(
                function* (id: number, patch: Partial<Pick<TransactionCreateEntityInterface, 'yieldKind' | 'yieldSourceAccountId'>>) {
                    const { existing, foreignLeg } = yield* findForUserEdit(id);

                    if (!isDefined(existing) || isDefined(foreignLeg)) {
                        return existing;
                    }

                    return yield* transactionRepository.updateById(id, {
                        updatedBy: TransactionUpdatedByEnum.USER,
                        ...(yield* resolveYieldPatch(existing, patch))
                    });
                },
                effect => Db.transaction(effect)
            ),
            updateById: Effect.fn('TransactionService.updateById')(
                function* (
                    id: number,
                    input: TransactionUpdateServiceInputInterface,
                    originalEntries?: TransactionUpdateServiceInputInterface['entries']
                ) {
                    const { existing: existingTransaction, foreignLeg } = yield* findForUserEdit(id);

                    if (isDefined(foreignLeg)) {
                        return foreignLeg;
                    }

                    if (
                        isDefined(existingTransaction) &&
                        (existingTransaction.type === TransactionTypeEnum.TRANSFER || input.type === TransactionTypeEnum.TRANSFER)
                    ) {
                        yield* assertTransferUpdateSafe(existingTransaction, input, originalEntries);
                    }

                    yield* transactionDepositSafetyService.assertNoDepositExpenseInputs([
                        {
                            entries: input.entries,
                            fromAccountId: input.fromAccountId ?? existingTransaction?.fromAccountId ?? null,
                            type: input.type ?? existingTransaction?.type ?? TransactionTypeEnum.EXPENSE
                        }
                    ]);

                    const isConsolidated = isDefined(existingTransaction?.consolidationType);
                    const incomeMoveSeconds = resolveIncomeMoveSeconds(existingTransaction, input);
                    if (incomeMoveSeconds > EXISTING_TRANSFER_DUPLICATE_TIME_WINDOW_SECONDS) {
                        yield* removedIncomeRepository.remember(id);
                    }
                    const transaction = yield* transactionRepository.updateById(id, {
                        title: input.title,
                        comment: input.comment,
                        type: input.type,
                        operatedAt: input.operatedAt,
                        fromAccountId: input.fromAccountId,
                        toAccountId: input.toAccountId,
                        exchangeRate: input.exchangeRate,
                        updatedBy: TransactionUpdatedByEnum.USER,
                        ...(yield* resolveYieldPatch(existingTransaction, input))
                    });

                    yield* upsertTransactionEntriesAndTags({
                        transactionId: id,
                        storedEntries: existingTransaction?.entries ?? [],
                        input: { ...input, entries: resolveOperationMetadata(input.entries, existingTransaction?.entries ?? []) },
                        operatedAt: transaction.operatedAt,
                        isConsolidated
                    });
                    if (isPositiveNumber(incomeMoveSeconds)) {
                        yield* removedIncomeRepository.forgetReturned(id);
                    }
                    yield* transactionDebtSettlementService.resyncInTransaction(id);

                    yield* accountBalanceIncrementalService.updateBalancesByAccountIds([
                        ...(existingTransaction?.entries.map(entry => entry.accountId) ?? []),
                        ...getInputAccountIds([input])
                    ]);

                    return transaction;
                },
                effect => Db.transaction(effect)
            )
        };
    })
}) {
    static readonly layer = Layer.effect(TransactionService, TransactionService.make).pipe(
        Layer.provide([
            AccountRepository.layer,
            TransactionEntryRepository.layer,
            TransactionRepository.layer,
            TransactionYieldRepository.layer,
            TransactionTagsRepository.layer,
            DebtEventRepository.layer,
            AccountBalanceIncrementalService.layer,
            EntryBaseValuationService.layer,
            RemovedIncomeRepository.layer,
            ImportedTransactionEntryUpdateService.layer,
            TransactionBatchCreateService.layer,
            TransactionDebtSettlementService.layer,
            TransactionDepositSafetyService.layer,
            UnconsolidationService.layer
        ])
    );
}
