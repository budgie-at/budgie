import { buildConsolidationScopeFromTransactions } from '@budgie/consolidation';
import { AccountRepository, BankIntegrationRepository, Db, SyncModeEnum, SyncRepository } from '@budgie/contracts';
import { AccountBalanceIncrementalService, TransactionImportService, TransactionService } from '@budgie/ledger';
import { RuleEngineService } from '@budgie/rules';
import { millisecondsInSecond } from 'date-fns/constants';
import * as Effect from 'effect/Effect';

import { isDefined, isNotEmptyArray, isPositiveNumber } from '@rnw-community/shared';

import { SyncWorkload } from '../port/sync-workload.port';
import { AccountReissueMergeService } from '../service/account-reissue-merge.service';
import { FileImportAccountService } from '../service/file-import-account.service';
import { SyncBalanceReconciliationService } from '../service/sync-balance-reconciliation.service';
import { SyncOperationMetadataService } from '../service/sync-operation-metadata.service';

import { buildFileSyncImportReview } from './build-file-sync-import-review.util';
import { isKnownSyncTransaction } from './is-known-sync-transaction.util';
import { makeSyncService } from './make-sync-service.util';
import { mapBankTransactionToCreateInput } from './map-bank-transaction-to-create-input.util';

import type { FileBankSyncAccountImportResultInterface } from '../interface/file-bank-sync-account-import-result.interface';
import type { FileBankSyncImportResultInterface } from '../interface/file-bank-sync-import-result.interface';
import type { FileBasedSyncClientInterface } from '../interface/file-based-sync-client.interface';
import type { FileSyncServiceDefinitionInterface } from '../interface/file-sync-service-definition.interface';
import type { ImportContextInterface } from '../interface/import-context.interface';
import type { SyncAccountInterface } from '../interface/sync-account.interface';
import type { SyncTransactionInterface } from '../interface/sync-transaction.interface';
import type { AccountEntityInterface } from '@budgie/contracts';

export const makeFileSyncService = Effect.fnUntraced(function* (definition: FileSyncServiceDefinitionInterface) {
    const syncWorkload = yield* SyncWorkload;
    const accountRepository = yield* AccountRepository;
    const bankIntegrationRepository = yield* BankIntegrationRepository;
    const syncRepository = yield* SyncRepository;
    const accountBalanceIncrementalService = yield* AccountBalanceIncrementalService;
    const transactionImportService = yield* TransactionImportService;
    const transactionService = yield* TransactionService;
    const syncOperationMetadataService = yield* SyncOperationMetadataService;
    const ruleEngineService = yield* RuleEngineService;
    const accountReissueMergeService = yield* AccountReissueMergeService;
    const fileImportAccountService = yield* FileImportAccountService;
    const syncBalanceReconciliationService = yield* SyncBalanceReconciliationService;
    const syncService = yield* makeSyncService(definition);
    const resolveMccCategoryLookupKey =
        definition.resolveMccCategoryLookupKey ?? ((transaction: SyncTransactionInterface) => transaction.category ?? '');

    const buildImportResult = (
        accountCount: number,
        accountImportResults: FileBankSyncAccountImportResultInterface[]
    ): FileBankSyncImportResultInterface => {
        const parsedTransactionCount = accountImportResults.reduce((total, result) => total + result.parsedTransactionCount, 0);
        const newTransactionCount = accountImportResults.reduce((total, result) => total + result.newTransactions.length, 0);

        return {
            accountCount,
            existingTransactionCount: parsedTransactionCount - newTransactionCount,
            newTransactionCount,
            parsedTransactionCount,
            skippedTransactionCount: 0
        };
    };

    const createBankSyncRecord = Effect.fnUntraced(function* (accountId: number) {
        const existingSync = yield* syncRepository.getByAccountId(accountId);
        if (isDefined(existingSync)) {
            return;
        }

        yield* syncRepository.create({
            accountId,
            provider: definition.provider,
            enabled: true,
            mode: SyncModeEnum.FORWARD
        });
    });

    const linkFileImportIntegration = Effect.fnUntraced(function* (account: AccountEntityInterface) {
        if (isDefined(account.integrationId)) {
            return;
        }

        const existingIntegration = yield* bankIntegrationRepository.findFileImportIntegration(definition.provider);
        const integration = existingIntegration ?? (yield* bankIntegrationRepository.create({ provider: definition.provider, token: '' }));

        yield* accountRepository.updateById(account.id, { integrationId: integration.id });
    });

    const importAccountTransactions = Effect.fnUntraced(function* (
        client: FileBasedSyncClientInterface,
        bankAccount: SyncAccountInterface,
        context: ImportContextInterface
    ) {
        const existingAccount = yield* syncService.findExistingSyncAccount(bankAccount);
        yield* fileImportAccountService.requireActiveAccount(definition, bankAccount, existingAccount);
        const isRestored = !isDefined(existingAccount) && (yield* fileImportAccountService.restoreArchivedAccount(bankAccount, definition));
        const account = yield* syncService.getOrCreateSyncAccount(bankAccount);
        yield* createBankSyncRecord(account.id);
        yield* linkFileImportIntegration(account);
        const sync = yield* syncRepository.getByAccountId(account.id);
        const isDelivered = yield* fileImportAccountService.resolveIsDelivered(account.id, definition.provider, sync);
        const snapshot = client.getBalanceSnapshot?.(bankAccount.id);
        if (isDefined(snapshot)) {
            yield* syncBalanceReconciliationService.reconcileStatement(account.id, definition.provider, snapshot);
        }
        const [existingTransactionIdMap, deletedExternalIds] = isRestored
            ? yield* transactionService.findKnownExternalIds(definition.provider)
            : [context.existingTransactionIdMap, context.deletedExternalIds];
        const isImportable = (transaction: SyncTransactionInterface) =>
            !isDelivered(transaction.time * millisecondsInSecond) &&
            (isKnownSyncTransaction(transaction, existingTransactionIdMap) || !isKnownSyncTransaction(transaction, deletedExternalIds));
        const importableTransactions = client.getTransactions(bankAccount.id).filter(isImportable);
        const transferLegDuplicates = yield* fileImportAccountService.claimTransferLegDuplicates(
            account.id,
            definition,
            importableTransactions,
            existingTransactionIdMap
        );
        const transactions = importableTransactions.filter(transaction => !transferLegDuplicates.has(transaction));
        if (!isNotEmptyArray(transactions)) {
            return {
                newTransactions: [],
                refilledTransactions: [],
                rematchTransactions: [],
                ruleTransactionInputs: [],
                deferredRuleTransactionIds: [],
                deferredRuleTransactionInputs: [],
                parsedTransactionCount: 0
            } satisfies FileBankSyncAccountImportResultInterface;
        }
        const transactionInputs = yield* syncOperationMetadataService.applyToInputs(
            transactions.map(transaction => {
                const lookup = context.mccCategoryLookupMap.get(resolveMccCategoryLookupKey(transaction)) ?? null;

                return mapBankTransactionToCreateInput(transaction, account.id, lookup, definition.provider);
            }),
            transactions
        );
        const imported = transactionImportService.prepareImportedInputs(transactionInputs, existingTransactionIdMap);
        const wasNotPreviouslyImported = ({ externalId }: { externalId: string | null }) =>
            !isDefined(externalId) || !imported.externalIdMap.has(externalId);
        const newInputs = imported.transactionInputs.filter(wasNotPreviouslyImported);
        const ruled = yield* ruleEngineService.prepareCreateInputsForRules(newInputs);
        const ruledInputs = new Map(newInputs.map((input, index) => [input, ruled.transactionInputs[index]]));
        const prepared = {
            ...imported,
            transactionInputs: imported.transactionInputs.map(input => ruledInputs.get(input) ?? input)
        };

        const {
            transactions: upsertedTransactions,
            refilledTransactions,
            rematchTransactions
        } = yield* transactionImportService.bulkUpsertPreparedImported(prepared, { shouldUpdateBalances: false });

        if (isNotEmptyArray(upsertedTransactions)) {
            yield* accountBalanceIncrementalService.updateBalancesByAccountIds([account.id]);
        }

        const newTransactions = upsertedTransactions.filter(wasNotPreviouslyImported);
        const inputsByExternalId = new Map(prepared.transactionInputs.map(input => [input.externalId, input]));
        const pairedRefills = refilledTransactions.flatMap(transaction => {
            const input = inputsByExternalId.get(transaction.externalId);

            return isDefined(input) && input.fromAccountId === transaction.fromAccountId && input.toAccountId === transaction.toAccountId
                ? [{ transaction, input }]
                : [];
        });

        return {
            newTransactions,
            refilledTransactions: pairedRefills.map(({ transaction }) => transaction),
            rematchTransactions,
            ruleTransactionInputs: [...ruled.transactionInputs, ...pairedRefills.map(({ input }) => input)],
            deferredRuleTransactionIds: [
                ...ruled.postCreateIndexes.map(index => newTransactions[index]?.id).filter(isDefined),
                ...pairedRefills.map(({ transaction }) => transaction.id)
            ],
            deferredRuleTransactionInputs: [
                ...ruled.postCreateIndexes.map(index => ruled.transactionInputs[index]).filter(isDefined),
                ...pairedRefills.map(({ input }) => input)
            ],
            parsedTransactionCount: transactionInputs.length
        } satisfies FileBankSyncAccountImportResultInterface;
    });

    const importWork = Effect.fnUntraced(function* (client: FileBasedSyncClientInterface, bankAccounts: SyncAccountInterface[]) {
        const [mccCategoryLookupMap, [existingTransactionIdMap, deletedExternalIds]] = yield* Effect.all([
            definition.resolveMccCategoryIdMap(client, bankAccounts),
            transactionService.findKnownExternalIds(definition.provider)
        ]);
        const context: ImportContextInterface = { mccCategoryLookupMap, existingTransactionIdMap, deletedExternalIds };
        const accountImportResults = yield* Db.transaction(
            Effect.forEach(bankAccounts, bankAccount =>
                Effect.tap(importAccountTransactions(client, bankAccount, context), () => Effect.yieldNow)
            )
        );
        const mergedAccountCount = yield* accountReissueMergeService.mergeReissuedAccounts();

        const transactionsToProcess = accountImportResults.flatMap(result => [
            ...result.newTransactions,
            ...result.refilledTransactions,
            ...result.rematchTransactions
        ]);
        if (isPositiveNumber(mergedAccountCount)) {
            const mergedAccounts = yield* syncService.findAccountsByExternalId(bankAccounts.map(account => account.id));

            for (const [index, result] of accountImportResults.entries()) {
                const account = mergedAccounts.get(bankAccounts[index].id);

                yield* syncWorkload.enqueueRuleApplication(
                    [...result.newTransactions, ...result.refilledTransactions].map(transaction => transaction.id),
                    result.ruleTransactionInputs.map(input => ({
                        ...input,
                        fromAccountId: isDefined(input.fromAccountId) ? (account?.id ?? input.fromAccountId) : null,
                        toAccountId: isDefined(input.toAccountId) ? (account?.id ?? input.toAccountId) : null,
                        entries: input.entries.map(entry => ({ ...entry, accountId: account?.id ?? entry.accountId }))
                    }))
                );
            }
        } else {
            yield* syncWorkload.enqueueRuleApplication(
                accountImportResults.flatMap(result => result.deferredRuleTransactionIds),
                accountImportResults.flatMap(result => result.deferredRuleTransactionInputs)
            );
        }
        const scope = buildConsolidationScopeFromTransactions(transactionsToProcess);
        if (isDefined(scope)) {
            yield* syncWorkload.enqueueTransferConsolidation(scope);
        }

        return buildImportResult(bankAccounts.length, accountImportResults);
    });

    const importPrepared = <Meta, Failure>(
        prepare: Effect.Effect<{ client: FileBasedSyncClientInterface; bankAccounts: SyncAccountInterface[]; meta: Meta }, Failure, Db>
    ) =>
        syncWorkload.runUser(
            Effect.flatMap(prepare, ({ client, bankAccounts, meta }) =>
                Effect.map(importWork(client, bankAccounts), result => ({ result, meta }))
            )
        );

    const importParsed = (client: FileBasedSyncClientInterface, bankAccounts: SyncAccountInterface[]) =>
        Effect.map(importPrepared(Effect.succeed({ client, bankAccounts, meta: null })), ({ result }) => result);

    const parseFile = Effect.fnUntraced(function* (uri: string) {
        const { client, bankAccounts } = yield* definition.parseFile(uri);

        return { client, bankAccounts: yield* syncService.excludeExternalAccounts(bankAccounts) };
    });

    return {
        ...syncService,
        importParsed,
        importPrepared,
        importPreview: Effect.fn('AbstractFileSyncService.importPreview')(function* (uri: string) {
            const { bankAccounts } = yield* parseFile(uri);

            if (!isNotEmptyArray(bankAccounts)) {
                return [];
            }

            return yield* syncService.mapAccountsToPreview(bankAccounts);
        }),
        reviewImport: Effect.fn('AbstractFileSyncService.reviewImport')(function* (uri: string, selectedAccountIds: string[]) {
            const { client, bankAccounts } = yield* parseFile(uri);
            const selectedBankAccounts = bankAccounts.filter(account => selectedAccountIds.includes(account.id));
            const [existingTransactionIdMap, deletedExternalIds] = yield* transactionService.findKnownExternalIds(definition.provider);

            return buildFileSyncImportReview(client, selectedBankAccounts, existingTransactionIdMap, deletedExternalIds);
        }),
        executeImportForSelectedAccounts: Effect.fn('AbstractFileSyncService.executeImportForSelectedAccounts')(function* (
            uri: string,
            selectedAccountIds: string[]
        ) {
            const { client, bankAccounts } = yield* parseFile(uri);
            const selectedBankAccounts = bankAccounts.filter(account => selectedAccountIds.includes(account.id));

            if (!isNotEmptyArray(selectedBankAccounts)) {
                return;
            }

            yield* importParsed(client, selectedBankAccounts);
        }),
        quickImport: Effect.fn('AbstractFileSyncService.quickImport')(function* (uri: string) {
            const { client, bankAccounts } = yield* parseFile(uri);

            if (!isNotEmptyArray(bankAccounts)) {
                return buildImportResult(0, []);
            }

            const enabledAccountIds = new Set(
                (yield* syncRepository.getEnabledByProvider(definition.provider)).map(sync => sync.accountId)
            );
            const existingAccounts = yield* syncService.findAccountsByExternalId(bankAccounts.map(account => account.id));
            const newBankAccounts = yield* syncService.excludeKnownAccounts(bankAccounts);
            const isEnabled = (account: SyncAccountInterface) => {
                const existingAccount = existingAccounts.get(account.id);

                return isDefined(existingAccount) && enabledAccountIds.has(existingAccount.id);
            };
            const bankAccountsToImport = bankAccounts.filter(account => isEnabled(account) || newBankAccounts.includes(account));
            if (!isNotEmptyArray(bankAccountsToImport)) {
                return buildImportResult(0, []);
            }

            return yield* importParsed(client, bankAccountsToImport);
        })
    };
});
