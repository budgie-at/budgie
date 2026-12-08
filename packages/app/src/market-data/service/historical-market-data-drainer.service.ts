import { AccountRepository } from '@budgie/contracts';
import { SplitAdjustmentService } from '@budgie/ledger';
import { HistoricalMarketDataService, MarketPricedRevaluationService } from '@budgie/market';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { isDefined, isNotEmptyArray } from '@rnw-community/shared';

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
            const drainDelayMs = 500;
            const drainKey = 'historical-market-data';

            const drainNextJob = Effect.fn('HistoricalMarketDataDrainerService.drainNextJob')(function* () {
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
                        Effect.flatMap(hasDrainedJob =>
                            hasDrainedJob
                                ? drainNextJob().pipe(Effect.repeat({ while: shouldContinue => shouldContinue }), Effect.as(true))
                                : Effect.succeed(false)
                        ),
                        Effect.tap(workload.run(marketPricedRevaluationService.runCryptoStrictValuationStep())),
                        Effect.flatMap(hasDrainedJob =>
                            hasDrainedJob ? workload.run(splitAdjustmentService.reconcile(null)) : Effect.void
                        ),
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
            SplitAdjustmentService.layer
        ])
    );
}
