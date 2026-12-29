import { Db, TransactionEntryBaseValuationRepository, YIELD_TO_UI } from '@budgie/contracts';
import { EntryBaseValuationService, ExchangeRatesService, MarketPricedRevaluationService } from '@budgie/market';
import * as Arr from 'effect/Array';
import * as Cause from 'effect/Cause';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Reactivity from 'effect/reactivity/Reactivity';
import * as SubscriptionRef from 'effect/SubscriptionRef';

import { getErrorMessage, isDefined, isNotEmptyArray, isPositiveNumber } from '@rnw-community/shared';

import { AccountBalanceIncrementalService } from '../../account/service/account-balance-incremental.service';

import type { MoneyDataUpgradeRuntimeSnapshotInterface } from '../interface/money-data-upgrade-runtime-snapshot.interface';
import type { PendingBaseValuationBucketInterface } from '@budgie/contracts';

export class MoneyDataUpgradeService extends Context.Service<MoneyDataUpgradeService>()('@budgie/ledger/MoneyDataUpgradeService', {
    make: Effect.gen(function* () {
        const transactionEntryBaseValuationRepository = yield* TransactionEntryBaseValuationRepository;
        const exchangeRatesService = yield* ExchangeRatesService;
        const accountBalanceIncrementalService = yield* AccountBalanceIncrementalService;
        const entryBaseValuationService = yield* EntryBaseValuationService;
        const marketPricedRevaluationService = yield* MarketPricedRevaluationService;
        const reactivity = yield* Reactivity.Reactivity;
        const batchEntryCount = 1000;
        const initialSnapshot: MoneyDataUpgradeRuntimeSnapshotInterface = {
            isRunning: false,
            isUpdatingBalances: false,
            pendingEntryCount: 0,
            processedEntryCount: 0,
            totalEntryCount: 0,
            lastError: null
        };
        const progress = yield* SubscriptionRef.make(initialSnapshot);

        const updateProgress = (
            update: (snapshot: MoneyDataUpgradeRuntimeSnapshotInterface) => MoneyDataUpgradeRuntimeSnapshotInterface
        ): Effect.Effect<void> => SubscriptionRef.update(progress, update);

        const countProcessed = (entryCount: number): Effect.Effect<void> =>
            updateProgress(snapshot => ({
                ...snapshot,
                pendingEntryCount: Math.max(snapshot.pendingEntryCount - entryCount, 0),
                processedEntryCount: snapshot.processedEntryCount + entryCount
            }));

        const toPendingEntryBatches = (buckets: readonly PendingBaseValuationBucketInterface[]) => {
            const [, positioned] = Arr.mapAccum(buckets, 0, (entryOffset, bucket) => [
                entryOffset + bucket.entryCount,
                { bucket, batchIndex: Math.floor(entryOffset / batchEntryCount) }
            ]);

            return isNotEmptyArray(positioned)
                ? Arr.groupWith(positioned, (left, right) => left.batchIndex === right.batchIndex).map(batch =>
                      Arr.map(batch, ({ bucket }) => bucket)
                  )
                : [];
        };

        const valueBatchBuckets = Effect.fnUntraced(function* (
            batch: Arr.NonEmptyReadonlyArray<PendingBaseValuationBucketInterface>,
            baseInstrumentId: number
        ) {
            const { rate } = yield* entryBaseValuationService.makeRangeRates(
                Arr.headNonEmpty(batch).rateDate,
                Arr.lastNonEmpty(batch).rateDate
            );
            const valuedBuckets = yield* Effect.forEach(batch, ({ rateDate, sourceInstrumentId }) =>
                Effect.map(rate(sourceInstrumentId, baseInstrumentId, rateDate), baseExchangeRate => ({
                    rateDate,
                    sourceInstrumentId,
                    baseExchangeRate
                }))
            );

            yield* transactionEntryBaseValuationRepository.updateBaseValuationBuckets(baseInstrumentId, valuedBuckets);
        });

        const valuePendingEntryBatch = Effect.fn('MoneyDataUpgradeService.valuePendingEntryBatch')(function* (
            batch: Arr.NonEmptyReadonlyArray<PendingBaseValuationBucketInterface>,
            baseInstrumentId: number
        ) {
            yield* Db.transaction(valueBatchBuckets(batch, baseInstrumentId));
            yield* Effect.forEach(batch, bucket => countProcessed(bucket.entryCount), { discard: true });

            yield* YIELD_TO_UI;
        });

        const valuePendingEntries = Effect.fn('MoneyDataUpgradeService.valuePendingEntries')(function* (
            missingBaseInstrumentMessage: string
        ) {
            const baseInstrument = yield* exchangeRatesService.getBaseInstrument();

            if (!isDefined(baseInstrument) || !isPositiveNumber(baseInstrument.id)) {
                return yield* Effect.die(new Error(missingBaseInstrumentMessage));
            }

            const buckets = yield* transactionEntryBaseValuationRepository.findPendingBaseValuationBuckets(baseInstrument.id);
            const totalEntryCount = yield* transactionEntryBaseValuationRepository.countPendingBaseValuationEntries(baseInstrument.id);

            yield* updateProgress(snapshot => ({
                ...snapshot,
                pendingEntryCount: totalEntryCount,
                processedEntryCount: 0,
                totalEntryCount
            }));
            yield* Effect.forEach(toPendingEntryBatches(buckets), batch => valuePendingEntryBatch(batch, baseInstrument.id), {
                discard: true
            });
            yield* marketPricedRevaluationService.valuePendingEntries(baseInstrument.id, countProcessed);
            yield* transactionEntryBaseValuationRepository.rebaseSecurityTradeCosts(baseInstrument.id);
            yield* updateProgress(snapshot => ({ ...snapshot, isUpdatingBalances: true }));

            return yield* accountBalanceIncrementalService.updateAllBalances(true);
        });

        const readIdleSnapshot = Effect.fnUntraced(function* (missingBaseInstrumentMessage: string) {
            const baseInstrument = yield* exchangeRatesService.getBaseInstrument();

            if (!isDefined(baseInstrument) || !isPositiveNumber(baseInstrument.id)) {
                return { ...initialSnapshot, lastError: missingBaseInstrumentMessage };
            }

            const pendingEntryCount = yield* transactionEntryBaseValuationRepository.countPendingBaseValuationEntries(baseInstrument.id);

            return { ...initialSnapshot, pendingEntryCount, totalEntryCount: pendingEntryCount };
        });

        return {
            changes: SubscriptionRef.changes(progress),
            refreshSnapshot: Effect.fn('MoneyDataUpgradeService.refreshSnapshot')(function* (missingBaseInstrumentMessage: string) {
                const currentSnapshot = yield* SubscriptionRef.get(progress);

                if (currentSnapshot.isRunning) {
                    return currentSnapshot;
                }

                const idleSnapshot = yield* readIdleSnapshot(missingBaseInstrumentMessage);

                return yield* SubscriptionRef.modify(progress, snapshot =>
                    snapshot.isRunning ? [snapshot, snapshot] : [idleSnapshot, idleSnapshot]
                );
            }),
            run: Effect.fn('MoneyDataUpgradeService.run')(function* (missingBaseInstrumentMessage: string) {
                const isStarted = yield* SubscriptionRef.modify(progress, snapshot =>
                    snapshot.isRunning ? [false, snapshot] : [true, { ...initialSnapshot, isRunning: true }]
                );

                if (!isStarted) {
                    return yield* SubscriptionRef.get(progress);
                }

                const { pendingEntryCount } = yield* reactivity.withBatch(valuePendingEntries(missingBaseInstrumentMessage)).pipe(
                    Effect.andThen(readIdleSnapshot(missingBaseInstrumentMessage)),
                    Effect.onError(cause =>
                        updateProgress(snapshot => ({
                            ...snapshot,
                            isRunning: false,
                            isUpdatingBalances: false,
                            lastError: cause.pipe(Cause.squash, getErrorMessage)
                        }))
                    )
                );

                return yield* SubscriptionRef.updateAndGet(progress, snapshot => ({
                    ...snapshot,
                    pendingEntryCount,
                    isRunning: false,
                    isUpdatingBalances: false
                }));
            })
        };
    })
}) {
    static readonly layer = Layer.effect(MoneyDataUpgradeService, MoneyDataUpgradeService.make).pipe(
        Layer.provide([
            TransactionEntryBaseValuationRepository.layer,
            ExchangeRatesService.layer,
            AccountBalanceIncrementalService.layer,
            EntryBaseValuationService.layer,
            MarketPricedRevaluationService.layer
        ])
    );
}
