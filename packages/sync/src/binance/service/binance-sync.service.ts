import { AccountRepository, SyncModeEnum, SyncRepository, SyncStatusEnum } from '@budgie/contracts';
import { AccountBalanceIncrementalService } from '@budgie/ledger';
import { getUnixTime } from 'date-fns/getUnixTime';
import { min } from 'date-fns/min';
import { subHours } from 'date-fns/subHours';
import * as Clock from 'effect/Clock';
import * as Context from 'effect/Context';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Schema from 'effect/Schema';
import * as Semaphore from 'effect/Semaphore';

import { isDefined, isNotEmptyArray, isNotEmptyString, isPositiveNumber } from '@rnw-community/shared';

import { SyncDeferredError } from '../../core/error/sync-deferred.error';
import { SyncInvalidResponseError } from '../../core/error/sync-invalid-response.error';
import { SyncRegionUnavailableError } from '../../core/error/sync-region-unavailable.error';
import { SyncUnauthorizedError } from '../../core/error/sync-unauthorized.error';
import { pollingSyncDependenciesLayer } from '../../core/layer/polling-sync-dependencies.layer';
import { SyncWorkload } from '../../core/port/sync-workload.port';
import { SyncIntegrationTokenService } from '../../core/service/sync-integration-token.service';
import { makePollingSyncAccountSetup } from '../../core/utils/make-polling-sync-account-setup.util';
import { makePollingSyncService } from '../../core/utils/make-polling-sync-service.util';
import { resolveSyncProgressUpdate } from '../../core/utils/resolve-sync-progress-update.util';
import { BinanceSignedClient } from '../client/binance-signed.client';
import { BINANCE_ACCOUNT_DEFINITION } from '../constant/binance-account-definition.constant';
import { BinanceCredentialsSchema } from '../constant/binance-credentials.schema';
import { BinanceRateLimitMs } from '../constant/binance-rate-limit-ms.constant';
import { BinanceHistorySourceEnum } from '../enum/binance-history-source.enum';

import { BinanceAccountService } from './binance-account.service';
import { BinanceAssetCodeService } from './binance-asset-code.service';
import { BinanceBalanceCorrectionService } from './binance-balance-correction.service';
import { BinanceHistoryProgressService } from './binance-history-progress.service';
import { BinanceSourceCommitService } from './binance-source-commit.service';
import { BinanceTradeCursorService } from './binance-trade-cursor.service';

import type { SyncError } from '../../core/interface/sync-error.type';
import type { SyncTransactionInterface } from '../../core/interface/sync-transaction.interface';
import type { BinanceRunStateInterface } from '../interface/binance-run-state.interface';
import type { BinanceSourceCommitOptionsInterface } from '../interface/binance-source-commit-options.interface';
import type { BinanceTokenRunStateInterface } from '../interface/binance-token-run-state.interface';
import type { BinanceTransferInterface } from '../interface/binance-transfer.interface';
import type { SyncEntityInterface } from '@budgie/contracts';
import type * as HttpClient from 'effect/http/HttpClient';

const HISTORY_STARTED_AT = new Date('2017-07-01T00:00:00.000Z');

export class BinanceSyncService extends Context.Service<BinanceSyncService>()('@budgie/sync/BinanceSyncService', {
    make: Effect.gen(function* () {
        const accountRepository = yield* AccountRepository;
        const syncRepository = yield* SyncRepository;
        const accountBalanceIncrementalService = yield* AccountBalanceIncrementalService;
        const binanceAccountService = yield* BinanceAccountService;
        const binanceAssetCodeService = yield* BinanceAssetCodeService;
        const binanceBalanceCorrectionService = yield* BinanceBalanceCorrectionService;
        const binanceHistoryProgressService = yield* BinanceHistoryProgressService;
        const binanceSourceCommitService = yield* BinanceSourceCommitService;
        const binanceTradeCursorService = yield* BinanceTradeCursorService;
        const syncIntegrationTokenService = yield* SyncIntegrationTokenService;
        const syncWorkload = yield* SyncWorkload;
        const databaseLock = yield* Semaphore.make(1);
        const { provider } = BINANCE_ACCOUNT_DEFINITION;
        const createOrUpdateSync = yield* makePollingSyncAccountSetup(provider);
        const forwardOverlapHours = 24;
        const fiatRefreshIntervalMs = 23 * 60 * 60 * 1000;
        const createOnly = { enqueueExistingConsolidation: false, updateExistingAmounts: false };
        const updateExisting = { enqueueExistingConsolidation: false, updateExistingAmounts: true };
        const consolidateExisting = { enqueueExistingConsolidation: true, updateExistingAmounts: false };
        const newHistorySources = new Set([
            BinanceHistorySourceEnum.LOCKED_EARN,
            BinanceHistorySourceEnum.ETH_STAKING,
            BinanceHistorySourceEnum.DIVIDEND,
            BinanceHistorySourceEnum.DUST
        ]);
        const decodeCredentials = Schema.decodeUnknownEffect(Schema.fromJsonString(BinanceCredentialsSchema));
        const headOverlapSeconds = forwardOverlapHours * 60 * 60;
        const freshRunState = (deadlineAtMs: number, startedAtMs: number): BinanceRunStateInterface => ({
            deadlineAtMs,
            startedAtMs,
            startedAt: new Date(startedAtMs),
            isDeferred: false,
            providerSourceFailed: false,
            tokenRuns: new Map()
        });
        let run = freshRunState(Number.POSITIVE_INFINITY, 0);
        const fiatSyncedAtMsByToken = new Map<string, number>();
        const persistedCapitalPendingFromAtBySyncId = new Map<number, Date | null>();

        const isRunDeferred = () => run.isDeferred;

        const markRunDeferred = Effect.sync(() => {
            run = { ...run, isDeferred: true };
        });

        const saveProgress = <E, R>(sync: SyncEntityInterface, write: Effect.Effect<unknown, E, R>) =>
            databaseLock
                .withPermit(syncRepository.whileSyncing(sync.id, write))
                .pipe(Effect.flatMap(isSaved => (isSaved ? Effect.void : markRunDeferred)));

        const resolveWindowStart = (sync: SyncEntityInterface): Date =>
            sync.mode !== SyncModeEnum.BACKWARD && isDefined(sync.forwardSyncedAt)
                ? subHours(sync.forwardSyncedAt, forwardOverlapHours)
                : HISTORY_STARTED_AT;

        const resolveHeadStartSeconds = (headAt: number): number =>
            Math.max(getUnixTime(HISTORY_STARTED_AT), Math.floor(headAt / 1000) - headOverlapSeconds);

        const isFiatRefreshDue = (token: string): boolean => {
            const fiatSyncedAtMs = fiatSyncedAtMsByToken.get(token);

            return !isDefined(fiatSyncedAtMs) || run.startedAtMs - fiatSyncedAtMs >= fiatRefreshIntervalMs;
        };

        const getTokenRun = (token: string): BinanceTokenRunStateInterface => {
            const existingTokenRun = run.tokenRuns.get(token);
            if (isDefined(existingTokenRun)) {
                return existingTokenRun;
            }

            const tokenRun: BinanceTokenRunStateInterface = {
                transfersSynced: false,
                sourcesSynced: false,
                balancesAnchored: false,
                balancesCorrected: false,
                signedClient: new BinanceSignedClient(token, run.deadlineAtMs),
                exchangeAccounts: null
            };
            run = { ...run, tokenRuns: new Map(run.tokenRuns).set(token, tokenRun) };

            return tokenRun;
        };

        const patchTokenRun = (token: string, patch: Partial<BinanceTokenRunStateInterface>): void => {
            const tokenRun = getTokenRun(token);
            run = { ...run, tokenRuns: new Map(run.tokenRuns).set(token, { ...tokenRun, ...patch }) };
        };

        const getRunSignedClient = (token: string): BinanceSignedClient => getTokenRun(token).signedClient;

        const deferIfWalkDeferred = (token: string, source: BinanceHistorySourceEnum) =>
            Effect.suspend(() => (isDefined(getRunSignedClient(token).getDeferredFrontierMs(source)) ? markRunDeferred : Effect.void));

        const fetchExchangeAccounts = Effect.fnUntraced(function* (token: string) {
            const cachedExchangeAccounts = getTokenRun(token).exchangeAccounts;
            if (isDefined(cachedExchangeAccounts)) {
                return cachedExchangeAccounts;
            }

            const exchangeAccounts = yield* getRunSignedClient(token).getAccounts();
            patchTokenRun(token, { exchangeAccounts });

            return exchangeAccounts;
        });

        const anchorAllBalances = Effect.fnUntraced(function* (token: string) {
            const integration = yield* syncIntegrationTokenService.getOrCreateIntegration(provider, token);

            yield* binanceAccountService.attachOrphanAccounts(integration.id);
            const exchangeAccounts = yield* fetchExchangeAccounts(token);
            yield* binanceAccountService.anchorAllBalances(exchangeAccounts, integration.id);
            patchTokenRun(token, { balancesAnchored: true });
        });

        const commitSourceType = Effect.fnUntraced(function* (
            token: string,
            source: BinanceHistorySourceEnum,
            fetchSourceType: Effect.Effect<SyncTransactionInterface[], SyncError, HttpClient.HttpClient>,
            options: BinanceSourceCommitOptionsInterface
        ) {
            const transactions = yield* getRunSignedClient(token)
                .withPartialWalks(source, fetchSourceType)
                .pipe(
                    Effect.tapError(() =>
                        Effect.sync(() => {
                            run = { ...run, providerSourceFailed: true };
                        })
                    )
                );
            yield* deferIfWalkDeferred(token, source);

            if (!isNotEmptyArray(transactions)) {
                return 0;
            }
            const exchangeAccounts = yield* fetchExchangeAccounts(token);

            return yield* databaseLock.withPermit(binanceSourceCommitService.commitSources(token, exchangeAccounts, transactions, options));
        });

        const commitTransfers = Effect.fnUntraced(function* (transfers: BinanceTransferInterface[], token: string) {
            const exchangeAccounts = yield* fetchExchangeAccounts(token);

            return yield* databaseLock.withPermit(binanceSourceCommitService.commitTransfers(token, exchangeAccounts, transfers));
        });

        const commitCapitalRange = Effect.fnUntraced(function* (
            sync: SyncEntityInterface,
            token: string,
            fromUnixTime: number,
            toUnixTime: number | null
        ) {
            const client = getRunSignedClient(token);
            const pendingFromAt = sync.binanceCapitalPendingFromAt;
            const rangeStartUnixTime =
                !isDefined(toUnixTime) && isDefined(pendingFromAt) ? Math.min(fromUnixTime, getUnixTime(pendingFromAt)) : fromUnixTime;
            const committedCount = yield* commitSourceType(
                token,
                BinanceHistorySourceEnum.CAPITAL,
                client.getTransactions(BinanceHistorySourceEnum.CAPITAL, rangeStartUnixTime, toUnixTime),
                createOnly
            );
            const removedCount = yield* databaseLock.withPermit(
                binanceSourceCommitService.removeByExternalIds(token, client.getRejectedCapitalExternalIds())
            );
            const pendingFromAts = [client.getCapitalPendingFromAt(), isRunDeferred() ? pendingFromAt : null].filter(isDefined);
            const capitalPendingFromAt = isNotEmptyArray(pendingFromAts) ? min(pendingFromAts) : null;
            const persistedCapitalPendingFromAt = persistedCapitalPendingFromAtBySyncId.has(sync.id)
                ? (persistedCapitalPendingFromAtBySyncId.get(sync.id) ?? null)
                : pendingFromAt;
            if ((persistedCapitalPendingFromAt?.getTime() ?? null) !== (capitalPendingFromAt?.getTime() ?? null)) {
                yield* saveProgress(sync, syncRepository.update(sync.id, { binanceCapitalPendingFromAt: capitalPendingFromAt }));
                persistedCapitalPendingFromAtBySyncId.set(sync.id, capitalPendingFromAt);
            }

            return committedCount + removedCount;
        });

        const commitTransferRange = Effect.fnUntraced(function* (
            token: string,
            source: BinanceHistorySourceEnum,
            fetchTransfers: Effect.Effect<BinanceTransferInterface[], SyncError, HttpClient.HttpClient>
        ) {
            const transfers = yield* getRunSignedClient(token).withPartialWalks(source, fetchTransfers);
            yield* deferIfWalkDeferred(token, source);

            return yield* commitTransfers(transfers, token);
        });

        const commitFiatRange = Effect.fnUntraced(function* (token: string, fromUnixTime: number, toUnixTime: number | null) {
            const committedCount = yield* commitSourceType(
                token,
                BinanceHistorySourceEnum.FIAT,
                getRunSignedClient(token).getTransactions(BinanceHistorySourceEnum.FIAT, fromUnixTime, toUnixTime),
                updateExisting
            );
            const transferredCount = isRunDeferred()
                ? 0
                : yield* commitTransferRange(
                      token,
                      BinanceHistorySourceEnum.FIAT,
                      getRunSignedClient(token).getFiatPaymentTransfers(fromUnixTime, toUnixTime)
                  );
            if (!isRunDeferred()) {
                const syncedAtMs = yield* Clock.currentTimeMillis;
                fiatSyncedAtMsByToken.set(token, syncedAtMs);
            }

            return committedCount + transferredCount;
        });

        const syncHistorySource = Effect.fnUntraced(function* <E, R>(
            sync: SyncEntityInterface,
            token: string,
            source: BinanceHistorySourceEnum,
            fetchRange: (fromUnixTime: number, toUnixTime: number | null) => Effect.Effect<number, E, R>
        ) {
            if (isRunDeferred()) {
                return 0;
            }

            const isFiat = source === BinanceHistorySourceEnum.FIAT;
            const integration = yield* databaseLock.withPermit(syncIntegrationTokenService.getOrCreateIntegration(provider, token));
            const progress = yield* databaseLock.withPermit(binanceHistoryProgressService.find(integration.id, source));
            const lookbackSeconds = getUnixTime(HISTORY_STARTED_AT);
            const isBackfillPending = isDefined(progress)
                ? Math.floor(progress.tailAt / 1000) > lookbackSeconds
                : isFiat || newHistorySources.has(source) || sync.mode === SyncModeEnum.BACKWARD || !isDefined(sync.forwardSyncedAt);

            const client = getRunSignedClient(token);

            if (!isBackfillPending) {
                const isHeadResumable = sync.mode === SyncModeEnum.BACKWARD && isDefined(progress);
                const windowStartSeconds = isHeadResumable
                    ? resolveHeadStartSeconds(progress.headAt)
                    : getUnixTime(resolveWindowStart(sync));

                return isFiat && !isFiatRefreshDue(token) ? 0 : yield* fetchRange(windowStartSeconds, null);
            }

            let committedCount = 0;
            if (isDefined(progress)) {
                committedCount += yield* fetchRange(resolveHeadStartSeconds(progress.headAt), null);
                if (isRunDeferred() || client.isSourceSkipped(source)) {
                    return committedCount;
                }
                yield* saveProgress(
                    sync,
                    binanceHistoryProgressService.save(integration.id, source, { ...progress, headAt: run.startedAtMs })
                );
            }

            const tailAt = progress?.tailAt ?? Number.POSITIVE_INFINITY;
            committedCount += yield* fetchRange(lookbackSeconds, isDefined(progress) ? Math.ceil(progress.tailAt / 1000) : null);
            const nextTailAt = client.isSourceSkipped(source)
                ? run.startedAtMs
                : (client.getDeferredFrontierMs(source) ?? lookbackSeconds * 1000);
            yield* saveProgress(
                sync,
                binanceHistoryProgressService.save(integration.id, source, {
                    headAt: run.startedAtMs,
                    tailAt: Math.min(tailAt, nextTailAt)
                })
            );

            return committedCount;
        });

        const processTrades = Effect.fnUntraced(function* (sync: SyncEntityInterface, externalAccountId: string, token: string) {
            if (isRunDeferred() || getTokenRun(token).transfersSynced) {
                return 0;
            }

            const client = getRunSignedClient(token);
            const assetCodes = yield* binanceSourceCommitService.findAssetCodes(token);
            client.noteTouchedAssets(assetCodes);
            const transfers = yield* binanceTradeCursorService.fetchTransferBatch(client, sync, externalAccountId, {
                fromUnixTime: getUnixTime(resolveWindowStart(sync)),
                eligibleSoldOffBaseAssets: yield* binanceAssetCodeService.resolveEligibleSoldOffBaseAssets(provider)
            });
            const createdCount = yield* commitTransfers(transfers, token);
            yield* saveProgress(sync, binanceTradeCursorService.persistTradeCursors(sync, client));
            patchTokenRun(token, { transfersSynced: true });

            return createdCount;
        });

        const processSources = Effect.fnUntraced(function* (sync: SyncEntityInterface, token: string) {
            if (getTokenRun(token).sourcesSynced) {
                return 0;
            }

            const client = getRunSignedClient(token);
            const transactionSources = [
                [BinanceHistorySourceEnum.C2C, consolidateExisting],
                [BinanceHistorySourceEnum.EARN, updateExisting],
                [BinanceHistorySourceEnum.LOCKED_EARN, updateExisting],
                [BinanceHistorySourceEnum.ETH_STAKING, updateExisting],
                [BinanceHistorySourceEnum.DIVIDEND, createOnly]
            ] as const;
            const historySources = [
                ...transactionSources.map(([source, options]) => ({
                    source,
                    run: (fromUnixTime: number, toUnixTime: number | null) =>
                        commitSourceType(token, source, client.getTransactions(source, fromUnixTime, toUnixTime), options)
                })),
                {
                    source: BinanceHistorySourceEnum.CAPITAL,
                    run: (fromUnixTime: number, toUnixTime: number | null) => commitCapitalRange(sync, token, fromUnixTime, toUnixTime)
                },
                {
                    source: BinanceHistorySourceEnum.CONVERT,
                    run: (fromUnixTime: number, toUnixTime: number | null) =>
                        commitTransferRange(token, BinanceHistorySourceEnum.CONVERT, client.getConvertTransfers(fromUnixTime, toUnixTime))
                },
                {
                    source: BinanceHistorySourceEnum.DUST,
                    run: (fromUnixTime: number, toUnixTime: number | null) =>
                        commitTransferRange(token, BinanceHistorySourceEnum.DUST, client.getDustTransfers(fromUnixTime, toUnixTime))
                }
            ];
            const runHistorySource = <E, R>(
                source: BinanceHistorySourceEnum,
                runSource: (from: number, to: number | null) => Effect.Effect<number, E, R>
            ) => client.isolateSourceFailure(syncHistorySource(sync, token, source, runSource));
            persistedCapitalPendingFromAtBySyncId.set(sync.id, sync.binanceCapitalPendingFromAt);
            yield* fetchExchangeAccounts(token);
            const committedCounts = yield* Effect.forEach(historySources, ({ source, run }) => runHistorySource(source, run), {
                concurrency: 'unbounded'
            });
            persistedCapitalPendingFromAtBySyncId.delete(sync.id);
            const fiatCount = yield* runHistorySource(BinanceHistorySourceEnum.FIAT, (from, to) => commitFiatRange(token, from, to));
            if (!isRunDeferred() && !client.hasSourceFailure()) {
                patchTokenRun(token, { sourcesSynced: true });
            }

            return committedCounts.reduce((total, count) => total + count, fiatCount);
        });

        const runSyncPhases = Effect.fn('BinanceSyncService.runSyncPhases')(function* (
            sync: SyncEntityInterface,
            externalAccountId: string,
            token: string
        ) {
            let changedCount = 0;

            yield* Effect.gen(function* () {
                changedCount += yield* processSources(sync, token);
                yield* Effect.yieldNow;
                changedCount += yield* processTrades(sync, externalAccountId, token);
            }).pipe(Effect.catchTag('SyncDeferredError', () => markRunDeferred));

            return changedCount;
        });

        const completeIntegrationBackwardSyncs = Effect.fnUntraced(function* (sync: SyncEntityInterface, token: string) {
            const { sourcesSynced, transfersSynced } = getTokenRun(token);
            if (isRunDeferred() || !sourcesSynced || !transfersSynced) {
                return;
            }

            const now = yield* DateTime.nowAsDate;
            for (const backwardSync of yield* syncRepository.getPendingBackwardSync(provider)) {
                if ((yield* syncIntegrationTokenService.resolveAccountToken(provider, backwardSync.accountId)) === token) {
                    yield* syncRepository.update(backwardSync.id, {
                        ...resolveSyncProgressUpdate(backwardSync, { transactions: [], nextTo: now, nextFrom: now, completed: true }, now),
                        forwardSyncedAt: now,
                        ...(backwardSync.id === sync.id && { status: SyncStatusEnum.SYNCING })
                    });
                }
            }
        });

        const correctBalances = Effect.fnUntraced(function* (token: string) {
            const { sourcesSynced, transfersSynced, balancesCorrected, signedClient } = getTokenRun(token);
            if (isRunDeferred() || !sourcesSynced || !transfersSynced || balancesCorrected || signedClient.hasSourceFailure()) {
                return;
            }

            const integration = yield* syncIntegrationTokenService.getOrCreateIntegration(provider, token);
            const exchangeAccounts = yield* fetchExchangeAccounts(token);
            yield* binanceBalanceCorrectionService.correctAllBalances(exchangeAccounts, integration.id, run.startedAt);
            patchTokenRun(token, { balancesCorrected: true });
        });

        const pollingSyncService = yield* makePollingSyncService({
            ...BINANCE_ACCOUNT_DEFINITION,
            rateLimitMs: yield* BinanceRateLimitMs,
            executeSyncBatch: Effect.fn('BinanceSyncService.executeSyncBatch')(function* (sync: SyncEntityInterface, token: string) {
                const account = yield* accountRepository.findById(sync.accountId);
                const externalAccountId = account?.externalId ?? null;
                const now = yield* DateTime.nowAsDate;
                if (!isNotEmptyString(externalAccountId)) {
                    return { transactions: [], nextTo: now, nextFrom: now, completed: true };
                }

                const changedCount = isRunDeferred()
                    ? 0
                    : yield* Effect.ensuring(
                          runSyncPhases(sync, externalAccountId, token),
                          Effect.orDie(Effect.suspend(() => binanceTradeCursorService.persistRunWarning(sync, getRunSignedClient(token))))
                      );
                yield* saveProgress(sync, completeIntegrationBackwardSyncs(sync, token));
                yield* saveProgress(sync, correctBalances(token));
                if (isPositiveNumber(changedCount)) {
                    yield* accountBalanceIncrementalService.updateAllBalances(true);
                    yield* syncWorkload.enqueueTransferConsolidation();
                }
                yield* getRunSignedClient(token).failWithSourceFailure();

                const progressDate = isRunDeferred() ? (sync.backwardSyncFromAt ?? sync.forwardSyncFromAt ?? now) : now;

                return {
                    transactions: [],
                    transactionCount: changedCount,
                    nextTo: progressDate,
                    nextFrom: progressDate,
                    completed: !isRunDeferred()
                };
            }),
            beforeProcessRun: (tokens: readonly string[]) =>
                Effect.forEach(
                    tokens,
                    token =>
                        isRunDeferred() || getTokenRun(token).balancesAnchored
                            ? Effect.void
                            : anchorAllBalances(token).pipe(Effect.catchTag('SyncDeferredError', () => markRunDeferred)),
                    { discard: true }
                ),
            beforeSyncRun: (deadlineAtMs: number) =>
                Effect.map(Clock.currentTimeMillis, startedAtMs => {
                    run = freshRunState(deadlineAtMs, startedAtMs);
                }),
            afterSyncRun: () => {
                run = freshRunState(Number.POSITIVE_INFINITY, 0);
                persistedCapitalPendingFromAtBySyncId.clear();
            },
            isRunWorkComplete: () =>
                run.tokenRuns.size > 0 && [...run.tokenRuns.values()].every(tokenRun => tokenRun.sourcesSynced && tokenRun.transfersSynced),
            isRunDeferred,
            isRetryableError: error =>
                !(
                    Schema.is(SyncUnauthorizedError)(error) ||
                    Schema.is(SyncInvalidResponseError)(error) ||
                    Schema.is(SyncRegionUnavailableError)(error) ||
                    Schema.is(SyncDeferredError)(error)
                ),
            isCredentialWideError: error => Schema.is(SyncUnauthorizedError)(error),
            shouldKeepSyncsEnabledAfterError: error =>
                Schema.is(SyncRegionUnavailableError)(error) || (run.providerSourceFailed && Schema.is(SyncInvalidResponseError)(error))
        });

        return {
            ...pollingSyncService,
            fetchAccountsPreview: Effect.fn('BinanceSyncService.fetchAccountsPreview')(function* (token: string) {
                const previewClient = new BinanceSignedClient(token);
                yield* previewClient.assertReadOnlyKey();

                const exchangeAccounts = yield* previewClient.getAccounts();
                const supportedIds = new Set(
                    (yield* binanceAccountService.findResolvableAccounts(exchangeAccounts)).map(
                        resolvableAccount => resolvableAccount.exchangeAccount.id
                    )
                );

                return yield* pollingSyncService.mapAccountsToPreview(
                    exchangeAccounts,
                    exchangeAccount => !supportedIds.has(exchangeAccount.id)
                );
            }),
            updateAccountToken: Effect.fn('BinanceSyncService.updateAccountToken')(function* (accountId: number, token: string) {
                yield* decodeCredentials(token);
                const client = new BinanceSignedClient(token);
                yield* client.assertReadOnlyKey();
                const clientId = yield* client.getAccountUid();
                const currentIntegrationId = (yield* accountRepository.findById(accountId))?.integrationId;
                if (isDefined(currentIntegrationId)) {
                    yield* binanceAccountService.assertSameClient(currentIntegrationId, clientId);
                }

                yield* pollingSyncService.updateAccountToken(accountId, token);
                const rotatedIntegrationId = (yield* accountRepository.findById(accountId))?.integrationId;
                if (isDefined(rotatedIntegrationId)) {
                    yield* syncIntegrationTokenService.fillIntegrationClientId(rotatedIntegrationId, clientId);
                }
            }),
            setupAccountSyncBatch: Effect.fn('BinanceSyncService.setupAccountSyncBatch')(function* (token: string, externalIds: string[]) {
                const client = new BinanceSignedClient(token);
                const resolvableAccounts = yield* binanceAccountService.findResolvableAccounts(
                    (yield* client.getAccounts()).filter(exchangeAccount => externalIds.includes(exchangeAccount.id))
                );
                const accountUid = yield* client.getAccountUid();
                const integration = yield* binanceAccountService.resolveSetupIntegration(token, accountUid);

                for (const resolvableAccount of resolvableAccounts) {
                    const account = yield* binanceAccountService.setupAccount(resolvableAccount, integration.id);
                    yield* createOrUpdateSync(account.id, token);
                }

                if (isNotEmptyArray(resolvableAccounts)) {
                    yield* pollingSyncService.requestSync();
                }

                return resolvableAccounts.length;
            })
        };
    })
}) {
    static readonly layer = Layer.effect(BinanceSyncService, BinanceSyncService.make).pipe(
        Layer.provide([
            pollingSyncDependenciesLayer,
            AccountBalanceIncrementalService.layer,
            BinanceAccountService.layer,
            BinanceAssetCodeService.layer,
            BinanceBalanceCorrectionService.layer,
            BinanceHistoryProgressService.layer,
            BinanceSourceCommitService.layer,
            BinanceTradeCursorService.layer
        ])
    );
}
