import { AccountRepository, InstrumentRepository } from '@budgie/contracts';
import { SplitAdjustmentService } from '@budgie/ledger';
import { HistoricalMarketDataService, InstrumentMarketDataJobRepository, MarketPricedRevaluationService } from '@budgie/market';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Stream from 'effect/Stream';

import { isDefined, isNotEmptyArray } from '@rnw-community/shared';

import { NetworkTypeEnum } from '../../@generic/enum/network-type.enum';
import { NetworkService } from '../../@generic/service/network.service';
import { Workload } from '../../@generic/service/workload.service';
import { waitForIdle } from '../../@generic/utils/wait-for-idle.util';

import type { AccountEntityInterface } from '@budgie/contracts';

export class HistoricalMarketDataDrainerService extends Context.Service<HistoricalMarketDataDrainerService>()(
    '@budgie/app/HistoricalMarketDataDrainerService',
    {
        make: Effect.gen(function* () {
            const workload = yield* Workload;
            const accountRepository = yield* AccountRepository;
            const historicalMarketDataService = yield* HistoricalMarketDataService;
            const marketPricedRevaluationService = yield* MarketPricedRevaluationService;
            const splitAdjustmentService = yield* SplitAdjustmentService;
            const networkService = yield* NetworkService;
            const instrumentRepository = yield* InstrumentRepository;
            const instrumentMarketDataJobRepository = yield* InstrumentMarketDataJobRepository;
            const drainDelayMs = 500;
            const drainKey = 'historical-market-data';

            const awaitConnectivityForOpenJobs = Effect.fn('HistoricalMarketDataDrainerService.awaitConnectivityForOpenJobs')(function* () {
                if ((yield* networkService.current) !== NetworkTypeEnum.OFFLINE) {
                    return;
                }

                const instruments = yield* instrumentRepository.getAll;

                if (yield* instrumentMarketDataJobRepository.hasActiveForInstruments(instruments.map(instrument => instrument.id))) {
                    yield* networkService.changes.pipe(
                        Stream.takeUntil(networkType => networkType !== NetworkTypeEnum.OFFLINE),
                        Stream.runDrain
                    );
                }
            });

            const drainNextJob = Effect.fn('HistoricalMarketDataDrainerService.drainNextJob')(function* () {
                yield* awaitConnectivityForOpenJobs();

                const job = yield* workload.run(historicalMarketDataService.claimNextJob);

                if (!isDefined(job)) {
                    return false;
                }

                yield* historicalMarketDataService.fetchJobData(job).pipe(
                    Effect.tap(result =>
                        isNotEmptyArray(result.unsupportedInstruments)
                            ? Effect.logWarning(
                                  'Historical fiat rates unavailable',
                                  result.unsupportedInstruments.map(instrument => instrument.code)
                              )
                            : Effect.void
                    ),
                    Effect.flatMap(result => workload.run(historicalMarketDataService.storeJobData(job, result))),
                    Effect.catchCause(cause => workload.run(historicalMarketDataService.failJob(job, cause)))
                );

                return true;
            });

            const scheduleDrain = Effect.fn('HistoricalMarketDataDrainerService.scheduleDrain')(function* () {
                yield* workload.schedule(
                    drainKey,
                    Effect.sleep(drainDelayMs).pipe(
                        Effect.andThen(waitForIdle),
                        Effect.andThen(drainNextJob()),
                        Effect.repeat({ while: shouldContinue => shouldContinue }),
                        Effect.andThen(workload.run(marketPricedRevaluationService.runCryptoStrictValuationStep())),
                        Effect.andThen(workload.run(splitAdjustmentService.reconcile(null))),
                        Effect.catch(Effect.logError)
                    )
                );
            });

            const enqueueAccounts = (accounts: AccountEntityInterface[]) =>
                historicalMarketDataService.enqueueAccounts(accounts).pipe(Effect.ensuring(scheduleDrain()));

            return {
                enqueueAccounts,
                scheduleDrain,
                enqueueActiveAccounts: Effect.fn('HistoricalMarketDataDrainerService.enqueueActiveAccounts')(function* () {
                    const activeAccounts = yield* accountRepository.getAllActiveAccounts;
                    yield* enqueueAccounts(activeAccounts);
                }),
                cancelScheduledDrain: workload.cancelScheduled(drainKey)
            };
        })
    }
) {
    static readonly layer = Layer.effect(HistoricalMarketDataDrainerService, HistoricalMarketDataDrainerService.make).pipe(
        Layer.provide([
            Workload.layer,
            AccountRepository.layer,
            HistoricalMarketDataService.layer,
            MarketPricedRevaluationService.layer,
            SplitAdjustmentService.layer,
            NetworkService.layer,
            InstrumentRepository.layer,
            InstrumentMarketDataJobRepository.layer
        ])
    );
}
