import {
    PERSONAL_SYNC_ZONE,
    AccountDebtTypeEnum,
    AccountRepository,
    AccountTypeEnum,
    BORROWING_CATEGORY_SEED_KEY,
    CategoryRepository,
    CategorySourceEnum,
    Db,
    DebtEventDirectionEnum,
    DebtEventRepository,
    DebtEventSourceEnum,
    InstallmentPlanRepository,
    LENDING_CATEGORY_SEED_KEY,
    MccCategoryRepository,
    SettingsRepository,
    SyncRepository,
    TransactionEntryKindEnum,
    TransactionEntryRepository,
    TransactionRepository,
    TransactionTypeEnum,
    isBorrowLikeDebtType
} from '@budgie/contracts';
import { EntryBaseValuationService, ExchangeRatesService, applyExchangeRateConversion } from '@budgie/market';
import { t } from '@lingui/core/macro';
import * as Arr from 'effect/Array';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { isDefined, isNotEmptyArray } from '@rnw-community/shared';

import { AccountBalanceIncrementalService } from '../../account/service/account-balance-incremental.service';
import { TRANSACTION_BATCH_SIZE } from '../constant/transaction-batch-size.constant';
import { getTransactionCategoryEntries } from '../utils/get-transaction-category-entries.util';

import type { AttachDebtSettlementParamsInterface } from '../interface/attach-debt-settlement-params.interface';
import type {
    AccountEntityInterface,
    DebtEventEntityInterface,
    TransactionEntryEntityInterface,
    TransactionWithEntriesEntityInterface
} from '@budgie/contracts';

export class TransactionDebtSettlementService extends Context.Service<TransactionDebtSettlementService>()(
    '@budgie/ledger/TransactionDebtSettlementService',
    {
        make: Effect.gen(function* () {
            const accountRepository = yield* AccountRepository;
            const categoryRepository = yield* CategoryRepository;
            const mccCategoryRepository = yield* MccCategoryRepository;
            const settingsRepository = yield* SettingsRepository;
            const syncRepository = yield* SyncRepository;
            const debtEventRepository = yield* DebtEventRepository;
            const installmentPlanRepository = yield* InstallmentPlanRepository;
            const transactionEntryRepository = yield* TransactionEntryRepository;
            const transactionRepository = yield* TransactionRepository;
            const accountBalanceIncrementalService = yield* AccountBalanceIncrementalService;
            const exchangeRatesService = yield* ExchangeRatesService;
            const entryBaseValuationService = yield* EntryBaseValuationService;
            const dayBeforeAnyRate = '0000-01-01';

            const getPrimaryEntries = (transaction: Pick<TransactionWithEntriesEntityInterface, 'entries'>) =>
                getTransactionCategoryEntries(transaction.entries).filter(entry => entry.kind === TransactionEntryKindEnum.PRIMARY);

            const getPrimaryEntryOrFail = (transaction: TransactionWithEntriesEntityInterface) => {
                const primaryEntries = getPrimaryEntries(transaction);
                const [primaryEntry] = primaryEntries;

                if (!isDefined(primaryEntry) || primaryEntries.length !== 1) {
                    return Effect.die(new Error(t`Transaction must have exactly one primary entry`));
                }

                return Effect.succeed(primaryEntry);
            };

            const supportsDebtSettlement = ({ type }: Pick<TransactionWithEntriesEntityInterface, 'type'>) =>
                type === TransactionTypeEnum.EXPENSE || type === TransactionTypeEnum.INCOME;

            const assertTransactionSupportsDebtSettlement = (transaction: TransactionWithEntriesEntityInterface) => {
                if (supportsDebtSettlement(transaction)) {
                    return Effect.void;
                }

                return Effect.die(new Error(t`Could not attach debt`));
            };

            const assertDebtAccountIsNotPrimaryAccount = (
                primaryEntry: TransactionEntryEntityInterface,
                debtAccount: AccountEntityInterface
            ) => {
                if (primaryEntry.accountId === debtAccount.id) {
                    return Effect.die(new Error(t`Debt account cannot match transaction account`));
                }

                return Effect.void;
            };

            const getDebtEventDirection = (
                transaction: Pick<TransactionWithEntriesEntityInterface, 'type'>,
                debtAccount: Pick<AccountEntityInterface, 'debtType'>
            ): DebtEventDirectionEnum => {
                const isExpense = transaction.type === TransactionTypeEnum.EXPENSE;

                if (isBorrowLikeDebtType(debtAccount.debtType)) {
                    return isExpense ? DebtEventDirectionEnum.CLOSE : DebtEventDirectionEnum.OPEN;
                }

                return isExpense ? DebtEventDirectionEnum.OPEN : DebtEventDirectionEnum.CLOSE;
            };

            const getTransactionOrFail = Effect.fnUntraced(function* (transactionId: number) {
                const transaction = yield* transactionRepository.getByIdWithEntries(transactionId);

                if (!isDefined(transaction)) {
                    return yield* Effect.die(new Error(t`Transaction not found`));
                }

                return transaction;
            });

            const getDebtAccountOrFail = Effect.fnUntraced(function* (accountId: number) {
                const account = yield* accountRepository.findById(accountId);

                if (!isDefined(account) || account.type !== AccountTypeEnum.DEBT) {
                    return yield* Effect.die(new Error(t`Debt account not found`));
                }

                return account;
            });

            const getAccountInstrumentOrFail = Effect.fnUntraced(function* (accountId: number) {
                const account = yield* accountRepository.findById(accountId);

                if (!isDefined(account)) {
                    return yield* Effect.die(new Error(t`Account ${accountId} not found`));
                }

                return account.instrumentId;
            });

            const assertNoSettlement = Effect.fnUntraced(function* (transaction: TransactionWithEntriesEntityInterface) {
                const debtEvent = yield* debtEventRepository.findByTransactionId(transaction.id);

                if (isDefined(debtEvent)) {
                    return yield* Effect.die(new Error(t`Transaction already has a debt attachment`));
                }
            });

            const convertToDebtInstrumentAmount = Effect.fnUntraced(function* (
                primaryEntry: TransactionEntryEntityInterface,
                entryInstrumentId: number,
                debtAccount: AccountEntityInterface
            ) {
                const conversion = yield* exchangeRatesService.convertStrict(
                    entryInstrumentId,
                    debtAccount.instrumentId,
                    primaryEntry.amount
                );

                if (!isDefined(conversion)) {
                    return yield* Effect.die(new Error(t`Exchange rate not found`));
                }

                return conversion.amount;
            });

            const buildSettlementEventFields = Effect.fnUntraced(function* (
                transaction: Pick<TransactionWithEntriesEntityInterface, 'type' | 'operatedAt' | 'externalSource'>,
                debtAccount: AccountEntityInterface,
                primaryEntry: TransactionEntryEntityInterface
            ) {
                const entryInstrumentId = yield* getAccountInstrumentOrFail(primaryEntry.accountId);
                const isSameInstrument = entryInstrumentId === debtAccount.instrumentId;
                const amount = isSameInstrument
                    ? primaryEntry.amount
                    : yield* convertToDebtInstrumentAmount(primaryEntry, entryInstrumentId, debtAccount);
                const valuation = yield* entryBaseValuationService.valueMicroUnitEntry({
                    accountId: debtAccount.id,
                    amount,
                    operatedAt: transaction.operatedAt
                });

                return {
                    transactionEntryId: primaryEntry.id,
                    direction: getDebtEventDirection(transaction, debtAccount),
                    amount,
                    baseInstrumentId: valuation.baseInstrumentId,
                    baseExchangeRate: valuation.baseExchangeRate,
                    baseAmount: valuation.baseAmount,
                    operatedAt: transaction.operatedAt
                };
            });

            const machineGuessedCategorySources: ReadonlySet<CategorySourceEnum> = new Set([
                CategorySourceEnum.MCC_DEFAULT,
                CategorySourceEnum.AI
            ]);
            const derivedCategorySources: ReadonlySet<CategorySourceEnum> = new Set([
                ...machineGuessedCategorySources,
                CategorySourceEnum.DEBT_SETTLEMENT
            ]);

            const isCategoryReplaceable = (
                entry: Pick<TransactionEntryEntityInterface, 'categoryId' | 'categorySource'>,
                replaceableSources: ReadonlySet<CategorySourceEnum>
            ) => !isDefined(entry.categoryId) || replaceableSources.has(entry.categorySource);

            const findDebtPaymentCategory = Effect.fnUntraced(function* (
                debtAccount: Pick<AccountEntityInterface, 'debtType'>,
                syncZone: string
            ) {
                const seedKey = debtAccount.debtType === AccountDebtTypeEnum.LENT ? LENDING_CATEGORY_SEED_KEY : BORROWING_CATEGORY_SEED_KEY;

                return (
                    (yield* categoryRepository.findActiveBySeedKey(seedKey, syncZone)) ??
                    (yield* categoryRepository.findActiveBySeedKey(seedKey, PERSONAL_SYNC_ZONE))
                );
            });

            const inheritInstallmentCategory = Effect.fn('TransactionDebtSettlementService.inheritInstallmentCategory')(function* (
                debtAccountId: number
            ) {
                const parts = yield* installmentPlanRepository.findParts(debtAccountId);
                const sourcePart = parts.findLast(part => !isCategoryReplaceable(part, derivedCategorySources));

                if (!isDefined(sourcePart)) {
                    return;
                }

                const targetParts = parts.filter(
                    part => part.categoryId !== sourcePart.categoryId && isCategoryReplaceable(part, derivedCategorySources)
                );

                yield* Effect.forEach(
                    targetParts,
                    part =>
                        transactionEntryRepository.updateById(part.entryId, {
                            categoryId: sourcePart.categoryId,
                            categorySource: CategorySourceEnum.DEBT_SETTLEMENT
                        }),
                    { discard: true }
                );
            });

            const assignDebtPaymentCategory = Effect.fn('TransactionDebtSettlementService.assignDebtPaymentCategory')(function* (
                primaryEntry: TransactionEntryEntityInterface,
                debtAccount: Pick<AccountEntityInterface, 'id' | 'debtType'>
            ) {
                if (debtAccount.debtType === AccountDebtTypeEnum.INSTALLMENT) {
                    yield* inheritInstallmentCategory(debtAccount.id);

                    return false;
                }

                if (!isCategoryReplaceable(primaryEntry, machineGuessedCategorySources)) {
                    return false;
                }

                const entryAccount = yield* accountRepository.findById(primaryEntry.accountId);
                const category = yield* findDebtPaymentCategory(debtAccount, entryAccount?.syncZone ?? primaryEntry.syncZone);

                if (!isDefined(category)) {
                    return false;
                }

                yield* transactionEntryRepository.updateById(primaryEntry.id, {
                    categoryId: category.id,
                    categorySource: CategorySourceEnum.DEBT_SETTLEMENT
                });

                return true;
            });

            const revertDebtPaymentCategory = Effect.fnUntraced(function* (transaction: TransactionWithEntriesEntityInterface) {
                const [primaryEntry] = getPrimaryEntries(transaction);

                if (!isDefined(primaryEntry) || primaryEntry.categorySource !== CategorySourceEnum.DEBT_SETTLEMENT) {
                    return;
                }

                const mccDefaultCategoryId = isDefined(primaryEntry.mccCategoryId)
                    ? ((yield* mccCategoryRepository.findById(primaryEntry.mccCategoryId))?.defaultCategoryId ?? null)
                    : null;
                const isMccDefaultApplied =
                    isDefined(mccDefaultCategoryId) && (yield* settingsRepository.getSettings()).applyMccDefaultCategory;

                yield* transactionEntryRepository.updateById(primaryEntry.id, {
                    categoryId: isMccDefaultApplied ? mccDefaultCategoryId : null,
                    categorySource: isMccDefaultApplied ? CategorySourceEnum.MCC_DEFAULT : CategorySourceEnum.USER
                });
            });

            const resyncInTransaction = Effect.fn('TransactionDebtSettlementService.resyncInTransaction')(function* (
                transactionId: number
            ) {
                const debtEvent = yield* debtEventRepository.findByTransactionId(transactionId);

                if (!isDefined(debtEvent) || debtEvent.source !== DebtEventSourceEnum.INCOME_ATTACHMENT) {
                    return;
                }

                const transaction = yield* getTransactionOrFail(transactionId);
                const debtAccount = yield* getDebtAccountOrFail(debtEvent.debtAccountId);

                yield* assertTransactionSupportsDebtSettlement(transaction);
                const primaryEntry = yield* getPrimaryEntryOrFail(transaction);
                yield* assertDebtAccountIsNotPrimaryAccount(primaryEntry, debtAccount);

                const fields = yield* buildSettlementEventFields(transaction, debtAccount, primaryEntry);

                yield* debtEventRepository.updateById(debtEvent.id, fields);
                yield* assignDebtPaymentCategory(primaryEntry, debtAccount);
                yield* accountBalanceIncrementalService.updateBalancesByAccountIds([primaryEntry.accountId, debtAccount.id]);
            });

            const resyncConformingAttachment = Effect.fnUntraced(function* (
                attachment: Pick<DebtEventEntityInterface, 'transactionId' | 'debtAccountId'>
            ) {
                const transaction = isDefined(attachment.transactionId)
                    ? yield* transactionRepository.getByIdWithEntries(attachment.transactionId)
                    : null;
                const primaryEntries = isDefined(transaction) ? getPrimaryEntries(transaction) : [];
                const isConforming =
                    isDefined(transaction) &&
                    supportsDebtSettlement(transaction) &&
                    primaryEntries.length === 1 &&
                    primaryEntries[0].accountId !== attachment.debtAccountId;

                if (isConforming) {
                    yield* resyncInTransaction(transaction.id);
                }
            });

            const attach = Effect.fn('TransactionDebtSettlementService.attach')(
                function* (params: AttachDebtSettlementParamsInterface) {
                    const transaction = yield* getTransactionOrFail(params.transactionId);
                    const debtAccount = yield* getDebtAccountOrFail(params.debtAccountId);

                    yield* assertTransactionSupportsDebtSettlement(transaction);
                    yield* assertNoSettlement(transaction);
                    const primaryEntry = yield* getPrimaryEntryOrFail(transaction);
                    yield* assertDebtAccountIsNotPrimaryAccount(primaryEntry, debtAccount);

                    const fields = yield* buildSettlementEventFields(transaction, debtAccount, primaryEntry);

                    yield* debtEventRepository.create({
                        debtAccountId: debtAccount.id,
                        transactionId: transaction.id,
                        source: DebtEventSourceEnum.INCOME_ATTACHMENT,
                        ...fields
                    });
                    yield* transactionRepository.touchUpdatedAt(transaction.id);
                    yield* assignDebtPaymentCategory(primaryEntry, debtAccount);
                    yield* accountBalanceIncrementalService.updateBalancesByAccountIds([primaryEntry.accountId, debtAccount.id]);

                    return debtAccount;
                },
                effect => Db.transaction(effect)
            );

            const findUnsettledPayments = Effect.fnUntraced(function* (transactionIds: readonly number[]) {
                const debtEvents = yield* debtEventRepository.findByTransactionIds(transactionIds);
                const settledIds = new Set(debtEvents.map(debtEvent => debtEvent.transactionId));
                const transactions = (yield* Effect.forEach(Arr.chunksOf(transactionIds, TRANSACTION_BATCH_SIZE), ids =>
                    transactionRepository.findByIds(ids)
                )).flat();
                const transactionsById = new Map(transactions.map(transaction => [transaction.id, transaction]));

                return transactions.length === transactionIds.length
                    ? transactionIds
                          .filter(id => !settledIds.has(id))
                          .map(id => transactionsById.get(id))
                          .filter(isDefined)
                          .flatMap(transaction => {
                              const primaryEntries = getPrimaryEntries(transaction);

                              return primaryEntries.length === 1 ? [{ transaction, primaryEntry: primaryEntries[0] }] : [];
                          })
                    : [];
            });

            const haveUndatedBaseRates = Effect.fnUntraced(function* (instrumentIds: readonly number[]) {
                const baseInstrument = yield* exchangeRatesService.getBaseInstrument();

                if (!isDefined(baseInstrument)) {
                    return false;
                }

                const rates = yield* Effect.forEach([...new Set(instrumentIds)], instrumentId =>
                    entryBaseValuationService.resolveHistoricalBaseExchangeRateForDay(instrumentId, baseInstrument.id, dayBeforeAnyRate)
                );

                return rates.every(isDefined);
            });

            const attachTogether = Effect.fn('TransactionDebtSettlementService.attachTogether')(function* (
                transactionIds: readonly number[],
                debtAccountId: number
            ) {
                const payments = yield* findUnsettledPayments(transactionIds);
                const debtAccount = isNotEmptyArray(payments) ? yield* accountRepository.findById(debtAccountId) : null;

                if (!isDefined(debtAccount) || debtAccount.type !== AccountTypeEnum.DEBT) {
                    return false;
                }

                const isInstallment = debtAccount.debtType === AccountDebtTypeEnum.INSTALLMENT;
                const accountIds = [...new Set(payments.map(({ primaryEntry }) => primaryEntry.accountId))];
                const accounts = yield* accountRepository.findByIds(accountIds);
                const reconciledSyncs = yield* syncRepository.findReconciledByAccountIds([...accountIds, debtAccountId]);
                const reconciledIds = new Set(reconciledSyncs.map(({ accountId }) => accountId));
                const isOrdinary =
                    !reconciledIds.has(debtAccountId) &&
                    accounts.length === accountIds.length &&
                    accounts.every(({ id, type }) => id !== debtAccountId && type !== AccountTypeEnum.DEPOSIT) &&
                    payments.every(
                        ({ transaction }) =>
                            supportsDebtSettlement(transaction) &&
                            (!isInstallment || transaction.entries.every(entry => isCategoryReplaceable(entry, derivedCategorySources)))
                    );

                const revaluedAccounts = [debtAccount, ...accounts.filter(({ id }) => reconciledIds.has(id))];

                if (!isOrdinary || !(yield* haveUndatedBaseRates(revaluedAccounts.map(({ instrumentId }) => instrumentId)))) {
                    return false;
                }

                const rates = new Map<number, number>();

                for (const account of accounts) {
                    const rate = yield* exchangeRatesService.findCurrentConversionRate(account.instrumentId, debtAccount.instrumentId);

                    if (!isDefined(rate)) {
                        return false;
                    }

                    rates.set(account.id, rate);
                }

                const amounts = payments.map(
                    ({ primaryEntry }) => applyExchangeRateConversion(primaryEntry.amount, rates.get(primaryEntry.accountId) ?? 1).amount
                );
                const valuations = yield* entryBaseValuationService.valueMicroUnitEntries(
                    payments.map(({ transaction }, index) => ({
                        accountId: debtAccountId,
                        amount: amounts[index],
                        operatedAt: transaction.operatedAt
                    }))
                );
                const debtEvents = payments.map(({ transaction, primaryEntry }, index) => ({
                    debtAccountId,
                    transactionId: transaction.id,
                    source: DebtEventSourceEnum.INCOME_ATTACHMENT,
                    transactionEntryId: primaryEntry.id,
                    direction: getDebtEventDirection(transaction, debtAccount),
                    amount: amounts[index],
                    ...valuations[index],
                    operatedAt: transaction.operatedAt
                }));

                for (const batch of Arr.chunksOf(debtEvents, TRANSACTION_BATCH_SIZE)) {
                    yield* debtEventRepository.bulkCreate(batch);
                    yield* transactionRepository.touchUpdatedAtByIds(batch.map(({ transactionId }) => transactionId));
                }

                if (isInstallment) {
                    yield* inheritInstallmentCategory(debtAccountId);
                } else {
                    for (const account of accounts) {
                        const category = yield* findDebtPaymentCategory(debtAccount, account.syncZone);
                        const entryIds = payments
                            .filter(
                                ({ primaryEntry }) =>
                                    primaryEntry.accountId === account.id &&
                                    isCategoryReplaceable(primaryEntry, machineGuessedCategorySources)
                            )
                            .map(({ primaryEntry }) => primaryEntry.id);

                        if (isDefined(category)) {
                            yield* Effect.forEach(
                                Arr.chunksOf(entryIds, TRANSACTION_BATCH_SIZE),
                                ids =>
                                    transactionEntryRepository.updateByIds(ids, {
                                        categoryId: category.id,
                                        categorySource: CategorySourceEnum.DEBT_SETTLEMENT
                                    }),
                                { discard: true }
                            );
                        }
                    }
                }

                yield* accountBalanceIncrementalService.updateBalancesByAccountIds([...accountIds, debtAccountId]);

                return true;
            });

            return {
                attach,
                attachMany: Effect.fn('TransactionDebtSettlementService.attachMany')(
                    function* (transactionIds: readonly number[], debtAccountId: number) {
                        const uniqueIds = [...new Set(transactionIds)];

                        if (uniqueIds.length > 1 && (yield* attachTogether(uniqueIds, debtAccountId))) {
                            return;
                        }

                        for (const transactionId of transactionIds) {
                            const debtEvent = yield* debtEventRepository.findByTransactionId(transactionId);
                            const transaction = yield* getTransactionOrFail(transactionId);

                            if (!isDefined(debtEvent) && getPrimaryEntries(transaction).length === 1) {
                                yield* attach({ transactionId, debtAccountId });
                            }
                        }
                    },
                    effect => Db.transaction(effect)
                ),
                detach: Effect.fn('TransactionDebtSettlementService.detach')(
                    function* (transactionId: number) {
                        const transaction = yield* getTransactionOrFail(transactionId);
                        const debtEvent = yield* debtEventRepository.findByTransactionId(transactionId);

                        yield* debtEventRepository.deleteByTransactionId(transactionId);
                        yield* revertDebtPaymentCategory(transaction);
                        yield* transactionRepository.touchUpdatedAt(transactionId);
                        yield* accountBalanceIncrementalService.updateBalancesByAccountIds(
                            [
                                transaction.toAccountId,
                                transaction.fromAccountId,
                                isDefined(debtEvent) ? debtEvent.debtAccountId : null
                            ].filter(isDefined)
                        );
                    },
                    effect => Db.transaction(effect)
                ),
                inheritInstallmentCategory,
                repairDebtPaymentCategories: Effect.fn('TransactionDebtSettlementService.repairDebtPaymentCategories')(function* () {
                    yield* debtEventRepository.relinkAttachmentEntries;
                    yield* transactionEntryRepository.assignDebtPaymentCategory(BORROWING_CATEGORY_SEED_KEY, AccountDebtTypeEnum.BORROW);
                    yield* transactionEntryRepository.assignDebtPaymentCategory(LENDING_CATEGORY_SEED_KEY, AccountDebtTypeEnum.LENT);
                }),
                resyncInTransaction,
                resyncTransactions: Effect.fn('TransactionDebtSettlementService.resyncTransactions')(function* (transactionIds: number[]) {
                    const attachments = yield* debtEventRepository.findAttachmentsByTransactionIds(transactionIds);

                    yield* Effect.forEach(attachments, resyncConformingAttachment, { discard: true });
                })
            };
        })
    }
) {
    static readonly layer = Layer.effect(TransactionDebtSettlementService, TransactionDebtSettlementService.make).pipe(
        Layer.provide([
            AccountRepository.layer,
            CategoryRepository.layer,
            MccCategoryRepository.layer,
            SettingsRepository.layer,
            SyncRepository.layer,
            DebtEventRepository.layer,
            InstallmentPlanRepository.layer,
            TransactionEntryRepository.layer,
            TransactionRepository.layer,
            AccountBalanceIncrementalService.layer,
            ExchangeRatesService.layer,
            EntryBaseValuationService.layer
        ])
    );
}
