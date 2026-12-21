import { AccountRepository, AccountTypeEnum, BankIntegrationRepository, ExternalSourceEnum, UserIconNameEnum } from '@budgie/contracts';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { isDefined } from '@rnw-community/shared';

import { SyncAccountBalanceStateEnum } from '../../core/enum/sync-account-balance-state.enum';
import { SyncAccountTypeEnum } from '../../core/enum/sync-account-type.enum';
import { SyncProviderEnum } from '../../core/enum/sync-provider.enum';
import { SyncAccountUnavailableError } from '../../core/error/sync-account-unavailable.error';
import { SyncInvalidResponseError } from '../../core/error/sync-invalid-response.error';
import { fileSyncDependenciesLayer } from '../../core/layer/file-sync-dependencies.layer';
import { SyncFileReader } from '../../core/port/sync-file-reader.port';
import { generateDefaultSyncAccountTitle } from '../../core/utils/generate-default-sync-account-title.util';
import { makeFileSyncService } from '../../core/utils/make-file-sync-service.util';
import { parseWiseCsv } from '../parser/wise-csv.parser';

import type { SyncAccountInterface } from '../../core/interface/sync-account.interface';

export class WiseStatementImportService extends Context.Service<WiseStatementImportService>()('@budgie/sync/WiseStatementImportService', {
    make: Effect.gen(function* () {
        const accountRepository = yield* AccountRepository;
        const bankIntegrationRepository = yield* BankIntegrationRepository;
        const syncFileReader = yield* SyncFileReader;

        const buildBankAccount = (id: string, currencyCode: string): SyncAccountInterface => ({
            id,
            provider: SyncProviderEnum.WISE,
            currencyCode,
            currencyCodeNumeric: 0,
            balance: 0,
            balanceState: SyncAccountBalanceStateEnum.REPRESENTABLE,
            creditLimit: 0,
            type: SyncAccountTypeEnum.CHECKING
        });

        const parseFile = Effect.fn('WiseStatementImportService.parseFile')(function* (uri: string) {
            const text = yield* syncFileReader.readText(uri);
            const transactionsByCurrency = yield* parseWiseCsv(text).pipe(
                Effect.mapError(message => SyncInvalidResponseError.make({ provider: SyncProviderEnum.WISE, message }))
            );
            const bankAccounts = [...transactionsByCurrency.keys()].map(currencyCode => buildBankAccount(currencyCode, currencyCode));

            return {
                client: {
                    getAccounts: () => bankAccounts,
                    getTransactions: (currencyCode: string) => transactionsByCurrency.get(currencyCode) ?? []
                },
                bankAccounts
            };
        });

        const fileSyncService = yield* makeFileSyncService({
            provider: ExternalSourceEnum.WISE,
            accountType: AccountTypeEnum.BANK_SYNC,
            generateAccountTitle: account => generateDefaultSyncAccountTitle('Wise', account),
            accountIcon: () => UserIconNameEnum.Landmark,
            parseFile,
            requiresActiveAccounts: true,
            resolveMccCategoryIdMap: () => Effect.succeed(new Map())
        });

        return {
            importForIntegration: Effect.fn('WiseStatementImportService.importForIntegration')(function* (
                uri: string,
                integrationId: number
            ) {
                const { client, bankAccounts: fileBankAccounts } = yield* parseFile(uri);
                const { result, meta } = yield* fileSyncService.importPrepared(
                    Effect.gen(function* () {
                        const integration = yield* bankIntegrationRepository.findById(integrationId);
                        if (!isDefined(integration)) {
                            return yield* SyncAccountUnavailableError.make({
                                provider: ExternalSourceEnum.WISE,
                                accountId: String(integrationId),
                                message: 'Wise connection is no longer available'
                            });
                        }
                        const accounts = yield* accountRepository.findByIntegrationId(integrationId);
                        const matches = fileBankAccounts.flatMap(({ currencyCode }) => {
                            const candidates = accounts.filter(account => account.instrument.code === currencyCode);
                            const [account] = candidates;

                            return candidates.length === 1 && isDefined(account.externalId)
                                ? [
                                      {
                                          account,
                                          externalId: account.externalId,
                                          currencyCode,
                                          transactions: client.getTransactions(currencyCode)
                                      }
                                  ]
                                : [];
                        });
                        const transactionsByExternalId = new Map(matches.map(({ externalId, transactions }) => [externalId, transactions]));
                        const bankAccounts = matches.map(({ externalId, currencyCode }) => buildBankAccount(externalId, currencyCode));
                        const skippedTransactionCount =
                            fileBankAccounts.reduce((total, { currencyCode }) => total + client.getTransactions(currencyCode).length, 0) -
                            matches.reduce((total, { transactions }) => total + transactions.length, 0);

                        return {
                            client: {
                                getAccounts: () => bankAccounts,
                                getTransactions: (externalId: string) => transactionsByExternalId.get(externalId) ?? []
                            },
                            bankAccounts,
                            resolvedAccounts: new Map(matches.map(({ externalId, account }) => [externalId, account])),
                            meta: { accountCount: accounts.length, skippedTransactionCount }
                        };
                    })
                );

                return { ...result, ...meta };
            })
        };
    })
}) {
    static readonly layer = Layer.effect(WiseStatementImportService, WiseStatementImportService.make).pipe(
        Layer.provide([fileSyncDependenciesLayer, AccountRepository.layer, BankIntegrationRepository.layer])
    );
}
