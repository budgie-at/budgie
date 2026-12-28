import {
    AccountRepository,
    AccountTypeEnum,
    Db,
    DebtEventRepository,
    TransactionEntryCreateInputInterface,
    TransactionEntryRepository,
    TransactionRepository,
    TransactionTypeEnum,
    convertToMicroUnits
} from '@budgie/contracts';
import { EntryBaseValuationService, ExchangeRatesService } from '@budgie/market';
import { i18n } from '@lingui/core';
import { t } from '@lingui/core/macro';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { isDefined, isNotEmptyArray, isPositiveNumber } from '@rnw-community/shared';

import { DepositReceivingAmountMismatchError } from '../../account/error/deposit-receiving-amount-mismatch.error';
import { AccountBalanceIncrementalService } from '../../account/service/account-balance-incremental.service';
import { AccountService } from '../../account/service/account.service';
import { TRANSFER_CONVERSION_ERROR_MESSAGE } from '../constant/transfer-conversion-error-message.constant';
import { TransferConversionResultInterface } from '../interface/transfer-conversion-result.interface';
import { isTransferableAccount } from '../type-guard/is-transferable-account.type-guard';
import { assertTransferAccountsAreNotDebt } from '../utils/assert-transfer-accounts-are-not-debt.util';
import { buildTransferConversionEntries } from '../utils/build-transfer-conversion-entries.util';
import { buildTransferConversion } from '../utils/build-transfer-conversion.util';
import { getTransactionCategoryEntries } from '../utils/get-transaction-category-entries.util';
import { getTransferSourceAccountId } from '../utils/get-transfer-source-account-id.util';
import { transactionMapEntryInputToCreateEntity } from '../utils/transaction-map-entry-input-to-create-entity.util';

import type { ConvertToTransferParamsInterface } from '../interface/convert-to-transfer-params.interface';
import type { StartDepositInputInterface } from '../interface/start-deposit-input.interface';

export class TransactionTransferService extends Context.Service<TransactionTransferService>()('@budgie/ledger/TransactionTransferService', {
    make: Effect.gen(function* () {
        const accountRepository = yield* AccountRepository;
        const debtEventRepository = yield* DebtEventRepository;
        const transactionEntryRepository = yield* TransactionEntryRepository;
        const transactionRepository = yield* TransactionRepository;
        const accountBalanceIncrementalService = yield* AccountBalanceIncrementalService;
        const accountService = yield* AccountService;
        const exchangeRatesService = yield* ExchangeRatesService;
        const entryBaseValuationService = yield* EntryBaseValuationService;

        const requireTransferAccountId = (accountId: number | null, kind: 'source' | 'destination') => {
            if (isDefined(accountId)) {
                return Effect.succeed(accountId);
            }

            return Effect.die(
                new Error(kind === 'source' ? t`Transaction must have a source account` : t`Transaction must have a destination account`)
            );
        };

        const getTransferConversionTransaction = Effect.fnUntraced(function* (
            id: number,
            direction: 'expense' | 'income',
            consolidatedErrorMessage: string
        ) {
            const transaction = yield* transactionRepository.getByIdWithEntries(id);

            if (!isDefined(transaction)) {
                return yield* Effect.die(new Error(t`Transaction not found`));
            }

            if (isDefined(transaction.consolidationType) || isDefined(transaction.consolidationParentTransactionId)) {
                return yield* Effect.die(new Error(consolidatedErrorMessage));
            }

            const errorMessage = TRANSFER_CONVERSION_ERROR_MESSAGE[direction];
            const expectedType = direction === 'expense' ? TransactionTypeEnum.EXPENSE : TransactionTypeEnum.INCOME;

            if (transaction.type !== expectedType) {
                return yield* Effect.die(new Error(i18n._(errorMessage.wrongType)));
            }

            if (getTransactionCategoryEntries(transaction.entries).length !== 1) {
                return yield* Effect.die(new Error(i18n._(errorMessage.multiEntry)));
            }

            return transaction;
        });

        const prepareTransferConversion = Effect.fnUntraced(function* (
            direction: 'expense' | 'income',
            params: ConvertToTransferParamsInterface,
            counterAmount: number | null
        ) {
            const transaction = yield* getTransferConversionTransaction(
                params.id,
                direction,
                t`Consolidated transactions cannot be converted to transfers`
            );
            const isExpense = direction === 'expense';
            const fromAccountId = isExpense ? yield* requireTransferAccountId(transaction.fromAccountId, 'source') : params.accountId;
            const toAccountId = isExpense ? params.accountId : yield* requireTransferAccountId(transaction.toAccountId, 'destination');
            const [fromAccount, toAccount] = yield* Effect.all(
                [
                    accountService.findByIdIncludingArchivedOrFail(fromAccountId),
                    accountService.findByIdIncludingArchivedOrFail(toAccountId)
                ],
                { concurrency: 'unbounded' }
            );

            yield* assertTransferAccountsAreNotDebt([fromAccount, toAccount]);

            const [{ amount }] = getTransactionCategoryEntries(transaction.entries);
            const [source, target] = isExpense ? [fromAccount, toAccount] : [toAccount, fromAccount];

            return buildTransferConversion({
                transaction,
                sourceAccountId: source.id,
                targetAccountId: target.id,
                converted: isPositiveNumber(counterAmount)
                    ? { exchangeRate: amount / counterAmount, amount: counterAmount }
                    : yield* exchangeRatesService.convert(source.instrumentId, target.instrumentId, amount),
                customExchangeRate: params.customExchangeRate
            });
        });

        const mapInputFeeEntries = Effect.fnUntraced(function* (
            entries: TransactionEntryCreateInputInterface[],
            transactionId: number,
            operatedAt: Date
        ) {
            const valuations = yield* entryBaseValuationService.valueEntries(entries, operatedAt);

            return entries.map(entry => transactionMapEntryInputToCreateEntity(entry, transactionId, valuations.get(entry)));
        });

        const buildConversionEntries = Effect.fnUntraced(function* (
            params: ConvertToTransferParamsInterface,
            conversion: TransferConversionResultInterface
        ) {
            const { operatedAt } = conversion;
            const hasSuppliedFees = isNotEmptyArray(params.feeEntries);
            const conversionEntries = buildTransferConversionEntries(hasSuppliedFees ? { ...conversion, feeEntries: [] } : conversion);
            const valuations = yield* entryBaseValuationService.valueMicroUnitEntries(
                conversionEntries.map(({ accountId, amount }) => ({ accountId, amount, operatedAt }))
            );
            const suppliedEntities = hasSuppliedFees
                ? yield* mapInputFeeEntries(
                      params.feeEntries.map(entry => ({ ...entry, accountId: conversion.creditAccountId })),
                      params.id,
                      operatedAt
                  )
                : [];
            const carriedEntities = yield* mapInputFeeEntries([...(params.carriedFeeEntries ?? [])], params.id, operatedAt);

            return [
                ...conversionEntries.map((entry, index) => ({ ...entry, ...valuations[index] })),
                ...suppliedEntities,
                ...carriedEntities
            ];
        });

        const persistTransferConversion = Effect.fnUntraced(
            function* (
                params: ConvertToTransferParamsInterface,
                conversion: TransferConversionResultInterface,
                debtAccountId: number | null
            ) {
                const updated = yield* transactionRepository.updateById(params.id, {
                    type: conversion.transactionType,
                    fromAccountId: conversion.fromAccountId,
                    toAccountId: conversion.toAccountId,
                    exchangeRate: conversion.exchangeRate
                });

                const entries = yield* buildConversionEntries(params, conversion);

                if (isDefined(debtAccountId)) {
                    yield* debtEventRepository.deleteByTransactionId(params.id);
                }
                yield* transactionEntryRepository.deleteLedgerByTransactionId(params.id);
                yield* transactionEntryRepository.bulkCreate(entries);
                yield* accountBalanceIncrementalService.updateBalancesByAccountIds([
                    ...entries.map(entry => entry.accountId),
                    ...(isDefined(debtAccountId) ? [debtAccountId] : [])
                ]);

                return updated;
            },
            effect => Db.transaction(effect)
        );

        const convertToTransfer = Effect.fnUntraced(
            function* (params: ConvertToTransferParamsInterface, direction: 'expense' | 'income', counterAmount: number | null) {
                const conversion = yield* prepareTransferConversion(direction, params, counterAmount);
                const debtEvent = yield* debtEventRepository.findByTransactionId(params.id);

                return yield* persistTransferConversion(params, conversion, debtEvent?.debtAccountId ?? null);
            },
            effect => Db.transaction(effect)
        );

        const convertToTransferAccount = Effect.fn('TransactionTransferService.convertToTransferAccount')(
            function* (transactionId: number, targetAccountId: number) {
                const transaction = yield* transactionRepository.getByIdWithEntries(transactionId);

                if (!isDefined(transaction)) {
                    return false;
                }

                const sourceAccountId = getTransferSourceAccountId(transaction, targetAccountId);

                if (!isDefined(sourceAccountId)) {
                    return false;
                }

                const [source, target, debtEvent] = yield* Effect.all(
                    [
                        accountRepository.findById(sourceAccountId),
                        accountRepository.findById(targetAccountId),
                        debtEventRepository.findByTransactionId(transactionId)
                    ],
                    { concurrency: 'unbounded' }
                );

                if (!isTransferableAccount(source) || !isTransferableAccount(target) || isDefined(debtEvent)) {
                    return false;
                }

                const params: ConvertToTransferParamsInterface = {
                    id: transactionId,
                    accountId: targetAccountId,
                    customExchangeRate: 0,
                    feeEntries: []
                };
                const [{ amount }] = getTransactionCategoryEntries(transaction.entries);
                const conversion = buildTransferConversion({
                    transaction,
                    sourceAccountId: source.id,
                    targetAccountId: target.id,
                    converted: yield* exchangeRatesService.convert(source.instrumentId, target.instrumentId, amount),
                    customExchangeRate: 0
                });

                yield* persistTransferConversion(params, conversion, null);

                return true;
            },
            effect => Db.transaction(effect)
        );

        return {
            convertToTransferAccount,
            convertManyToTransferAccount: Effect.fn('TransactionTransferService.convertManyToTransferAccount')(
                function* (transactionIds: readonly number[], targetAccountId: number) {
                    const convertedIds: number[] = [];

                    for (const transactionId of transactionIds) {
                        if (yield* convertToTransferAccount(transactionId, targetAccountId)) {
                            convertedIds.push(transactionId);
                        }
                    }

                    return convertedIds;
                },
                effect => Db.transaction(effect)
            ),
            convertExpenseToTransfer: Effect.fn('TransactionTransferService.convertExpenseToTransfer')(function* (
                params: ConvertToTransferParamsInterface
            ) {
                return yield* convertToTransfer(params, 'expense', null);
            }),
            convertIncomeToTransfer: Effect.fn('TransactionTransferService.convertIncomeToTransfer')(function* (
                params: ConvertToTransferParamsInterface
            ) {
                return yield* convertToTransfer(params, 'income', null);
            }),
            startDepositFromExpense: Effect.fn('TransactionTransferService.startDepositFromExpense')(
                function* (transactionId: number, input: StartDepositInputInterface) {
                    const { receivingAmount, ...depositInput } = input;
                    const transaction = yield* getTransferConversionTransaction(
                        transactionId,
                        'expense',
                        t`Consolidated transactions cannot start a deposit`
                    );

                    const receivingMicroUnits = convertToMicroUnits(receivingAmount);

                    if (!isPositiveNumber(receivingMicroUnits) || !Number.isSafeInteger(receivingMicroUnits)) {
                        return yield* Effect.die(new Error(t`Receiving amount must be greater than zero`));
                    }

                    const transferAccountId = yield* requireTransferAccountId(transaction.fromAccountId, 'source');
                    const sourceAccount = yield* accountService.findByIdOrFail(transferAccountId);
                    const [sourceEntry] = getTransactionCategoryEntries(transaction.entries);

                    if (!isPositiveNumber(sourceEntry.amount) || !Number.isSafeInteger(sourceEntry.amount)) {
                        return yield* Effect.die(new Error('Invalid funding amount'));
                    }

                    if (depositInput.instrumentId === sourceAccount.instrumentId && receivingMicroUnits !== sourceEntry.amount) {
                        return yield* DepositReceivingAmountMismatchError.make();
                    }
                    const depositAccount = yield* accountService.createDeposit({
                        ...depositInput,
                        type: AccountTypeEnum.DEPOSIT,
                        iban: null,
                        integrationId: sourceAccount.integrationId,
                        currentBalance: 0
                    });

                    yield* convertToTransfer(
                        { id: transactionId, accountId: depositAccount.id, customExchangeRate: 0, feeEntries: [] },
                        'expense',
                        receivingMicroUnits
                    );

                    return depositAccount;
                },
                effect => Db.transaction(effect)
            ),
            convertIncomeFromAccount: Effect.fn('TransactionTransferService.convertIncomeFromAccount')(function* (
                transactionId: number,
                sourceAccountId: number,
                sourceAmount: number
            ) {
                return yield* convertToTransfer(
                    { id: transactionId, accountId: sourceAccountId, customExchangeRate: 0, feeEntries: [] },
                    'income',
                    sourceAmount
                );
            })
        };
    })
}) {
    static readonly layer = Layer.effect(TransactionTransferService, TransactionTransferService.make).pipe(
        Layer.provide([
            AccountRepository.layer,
            DebtEventRepository.layer,
            TransactionEntryRepository.layer,
            TransactionRepository.layer,
            AccountBalanceIncrementalService.layer,
            AccountService.layer,
            ExchangeRatesService.layer,
            EntryBaseValuationService.layer
        ])
    );
}
