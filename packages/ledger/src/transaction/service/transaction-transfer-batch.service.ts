import {
    AccountRepository,
    Db,
    DebtEventRepository,
    TransactionEntryRepository,
    TransactionEntryTypeEnum,
    TransactionRepository,
    TransactionTypeEnum
} from '@budgie/contracts';
import { EntryBaseValuationService, ExchangeRatesService } from '@budgie/market';
import * as Arr from 'effect/Array';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { isDefined, isNotEmptyArray } from '@rnw-community/shared';

import { AccountBalanceIncrementalService } from '../../account/service/account-balance-incremental.service';
import { TransferBatchOrderDependentError } from '../error/transfer-batch-order-dependent.error';
import { isTransferableAccount } from '../type-guard/is-transferable-account.type-guard';
import { buildTransferConversionEntries } from '../utils/build-transfer-conversion-entries.util';
import { buildTransferConversion } from '../utils/build-transfer-conversion.util';
import { getTransactionCategoryEntries } from '../utils/get-transaction-category-entries.util';
import { getTransferSourceAccountId } from '../utils/get-transfer-source-account-id.util';

import type { BalanceChangeInterface } from '../../account/interface/balance-change.interface';
import type { TransferConversionResultInterface } from '../interface/transfer-conversion-result.interface';
import type { AccountEntityInterface, TransactionWithEntriesEntityInterface } from '@budgie/contracts';

export class TransactionTransferBatchService extends Context.Service<TransactionTransferBatchService>()(
    '@budgie/ledger/TransactionTransferBatchService',
    {
        make: Effect.gen(function* () {
            const accountRepository = yield* AccountRepository;
            const debtEventRepository = yield* DebtEventRepository;
            const transactionEntryRepository = yield* TransactionEntryRepository;
            const transactionRepository = yield* TransactionRepository;
            const accountBalanceIncrementalService = yield* AccountBalanceIncrementalService;
            const exchangeRatesService = yield* ExchangeRatesService;
            const entryBaseValuationService = yield* EntryBaseValuationService;

            const keepsSourceBalance = (transaction: TransactionWithEntriesEntityInterface, sourceAccountId: number): boolean =>
                getTransactionCategoryEntries(transaction.entries).every(
                    entry =>
                        entry.accountId === sourceAccountId &&
                        entry.type ===
                            (transaction.type === TransactionTypeEnum.EXPENSE
                                ? TransactionEntryTypeEnum.CREDIT
                                : TransactionEntryTypeEnum.DEBIT)
                );

            const findRoute = (
                transaction: TransactionWithEntriesEntityInterface,
                targetAccountIds: readonly number[],
                accounts: ReadonlyMap<number, AccountEntityInterface>
            ) => {
                for (const targetAccountId of targetAccountIds) {
                    const sourceAccountId = getTransferSourceAccountId(transaction, targetAccountId);

                    if (isDefined(sourceAccountId)) {
                        const source = accounts.get(sourceAccountId);
                        const target = accounts.get(targetAccountId);

                        if (isTransferableAccount(source) && isTransferableAccount(target)) {
                            return { source, target };
                        }
                    }
                }

                return null;
            };

            const planConversions = Effect.fnUntraced(function* (targetAccountIdsByTransaction: ReadonlyMap<number, readonly number[]>) {
                const transactionIds = [...targetAccountIdsByTransaction.keys()];
                const transactions = new Map(
                    (yield* transactionRepository.findByIds(transactionIds)).map(transaction => [transaction.id, transaction])
                );
                const debtTransactionIds = new Set(
                    (yield* debtEventRepository.findByTransactionIds(transactionIds)).map(debtEvent => debtEvent.transactionId)
                );
                const accountIds = [
                    ...[...targetAccountIdsByTransaction.values()].flat(),
                    ...[...transactions.values()].flatMap(({ fromAccountId, toAccountId }) => [fromAccountId, toAccountId])
                ].filter(isDefined);
                const accounts = new Map(
                    (yield* accountRepository.findByIds([...new Set(accountIds)])).map(account => [account.id, account])
                );
                const convert = yield* exchangeRatesService.makeConverter();
                const conversions: TransferConversionResultInterface[] = [];

                for (const [transactionId, targetAccountIds] of targetAccountIdsByTransaction) {
                    const transaction = transactions.get(transactionId);
                    const route =
                        isDefined(transaction) && !debtTransactionIds.has(transactionId)
                            ? findRoute(transaction, targetAccountIds, accounts)
                            : null;

                    if (isDefined(transaction) && isDefined(route)) {
                        const { source, target } = route;

                        if (!keepsSourceBalance(transaction, source.id)) {
                            return yield* TransferBatchOrderDependentError.make();
                        }

                        const [{ amount }] = getTransactionCategoryEntries(transaction.entries);

                        conversions.push(
                            buildTransferConversion({
                                transaction,
                                sourceAccountId: source.id,
                                targetAccountId: target.id,
                                converted: yield* convert(source.instrumentId, target.instrumentId, amount),
                                customExchangeRate: 0
                            })
                        );
                    }
                }

                return conversions;
            });

            const buildBalanceChanges = ({
                isExpense,
                creditAccountId,
                creditAmount,
                debitAccountId,
                debitAmount,
                feeEntries,
                operatedAt
            }: TransferConversionResultInterface): BalanceChangeInterface[] => {
                const [targetChange, sourceAccountId] = isExpense
                    ? [{ accountId: debitAccountId, amount: debitAmount }, creditAccountId]
                    : [{ accountId: creditAccountId, amount: -creditAmount }, debitAccountId];
                const unchangedAccountIds = [sourceAccountId, ...feeEntries.map(entry => entry.accountId)];

                return [{ ...targetChange, operatedAt }, ...unchangedAccountIds.map(accountId => ({ accountId, amount: 0, operatedAt }))];
            };

            const persistConversions = Effect.fnUntraced(function* (conversions: readonly TransferConversionResultInterface[]) {
                const transactionIds = conversions.map(({ transactionId }) => transactionId);
                const drafts = conversions.flatMap(conversion =>
                    buildTransferConversionEntries(conversion).map(entry => ({ entry, operatedAt: conversion.operatedAt }))
                );
                const valuations = yield* entryBaseValuationService.valueMicroUnitEntries(
                    drafts.map(({ entry, operatedAt }) => ({ accountId: entry.accountId, amount: entry.amount, operatedAt }))
                );
                const conversionsByTransfer = Arr.groupBy(conversions, ({ fromAccountId, toAccountId, exchangeRate }) =>
                    [fromAccountId, toAccountId, exchangeRate].join(':')
                );

                for (const group of Object.values(conversionsByTransfer)) {
                    const [{ fromAccountId, toAccountId, exchangeRate }] = group;

                    yield* transactionRepository.convertToTransferByIds(
                        group.map(({ transactionId }) => transactionId),
                        { fromAccountId, toAccountId, exchangeRate }
                    );
                }

                yield* transactionEntryRepository.deleteLiveLedgerByTransactionIds(transactionIds);
                yield* transactionEntryRepository.bulkCreate(drafts.map(({ entry }, index) => ({ ...entry, ...valuations[index] })));
                yield* accountBalanceIncrementalService.updateBalancesByAccountIds(drafts.map(({ entry }) => entry.accountId));

                return transactionIds;
            });

            return {
                convertToFirstTransferAccount: Effect.fn('TransactionTransferBatchService.convertToFirstTransferAccount')(
                    function* (targetAccountIdsByTransaction: ReadonlyMap<number, readonly number[]>) {
                        const conversions = yield* planConversions(targetAccountIdsByTransaction);

                        if (!isNotEmptyArray(conversions)) {
                            return [];
                        }

                        if (!(yield* accountBalanceIncrementalService.canApplyChangesAtOnce(conversions.flatMap(buildBalanceChanges)))) {
                            return yield* TransferBatchOrderDependentError.make();
                        }

                        return yield* persistConversions(conversions);
                    },
                    effect => Db.transaction(effect)
                )
            };
        })
    }
) {
    static readonly layer = Layer.effect(TransactionTransferBatchService, TransactionTransferBatchService.make).pipe(
        Layer.provide([
            AccountRepository.layer,
            DebtEventRepository.layer,
            TransactionEntryRepository.layer,
            TransactionRepository.layer,
            AccountBalanceIncrementalService.layer,
            ExchangeRatesService.layer,
            EntryBaseValuationService.layer
        ])
    );
}
