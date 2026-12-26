import { AccountBalanceRepository, InstrumentRepository, TransactionTypeEnum, convertFromMicroUnits } from '@budgie/contracts';
import * as Arr from 'effect/Array';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { isDefined, isNotEmptyArray } from '@rnw-community/shared';

import { formatUtcDay } from '../../@generic/utils/format-utc-day.util';
import { InstrumentMarketEventRepository } from '../../market-data/repository/instrument-market-event.repository';
import { MarketDataCoverageRepository } from '../../market-data/repository/market-data-coverage.repository';
import { DailyValuationService } from '../../valuation/service/daily-valuation.service';

import type { PricePointInterface } from '../../valuation/interface/price-point.interface';
import type { PriceSeriesInterface } from '../../valuation/interface/price-series.interface';
import type { SyncRangeRatesInterface } from '../../valuation/interface/sync-range-rates.interface';
import type { PriceLookupType } from '../../valuation/type/price-lookup.type';
import type { AccountSplitHoldingInterface } from '../interface/account-split-holding.interface';
import type { AccountSplitMovementInterface } from '../interface/account-split-movement.interface';
import type { LedgerUnitEntryInterface } from '../interface/ledger-unit-entry.interface';
import type { RecognisedSplitAdjustmentInterface } from '../interface/recognised-split-adjustment.interface';
import type { AccountEntityInterface } from '@budgie/contracts';

export class WealthSplitService extends Context.Service<WealthSplitService>()('@budgie/market/WealthSplitService', {
    make: Effect.gen(function* () {
        const accountBalanceRepository = yield* AccountBalanceRepository;
        const instrumentRepository = yield* InstrumentRepository;
        const instrumentMarketEventRepository = yield* InstrumentMarketEventRepository;
        const marketDataCoverageRepository = yield* MarketDataCoverageRepository;
        const dailyValuationService = yield* DailyValuationService;

        const prepareSplitBasis = (adjustments: readonly RecognisedSplitAdjustmentInterface[]) => {
            if (!isNotEmptyArray(adjustments)) {
                return null;
            }

            const sharesByEventDate = new Map<string, { readonly day: string; readonly units: number }[]>();
            const splitByEventDate = new Map<string, RecognisedSplitAdjustmentInterface['splits'][number]>();

            for (const adjustment of adjustments) {
                for (const split of adjustment.splits) {
                    splitByEventDate.set(split.eventDate, split);
                    const eventShares = sharesByEventDate.get(split.eventDate);

                    if (isDefined(eventShares)) {
                        eventShares.push({ day: adjustment.day, units: split.units });
                    } else {
                        sharesByEventDate.set(split.eventDate, [{ day: adjustment.day, units: split.units }]);
                    }
                }
            }

            return [...splitByEventDate.values()]
                .sort((left, right) => left.eventDate.localeCompare(right.eventDate))
                .map(split => ({
                    split,
                    shares: sharesByEventDate.get(split.eventDate) ?? []
                }));
        };

        const toCurrentBasis = (preparedSplits: ReturnType<typeof prepareSplitBasis>, day: string, units: number) => {
            if (!isDefined(preparedSplits)) {
                return units;
            }

            let basisUnits = units;

            for (const { split, shares } of preparedSplits) {
                if (day >= split.eventDate) {
                    for (const share of shares) {
                        if (day < share.day) {
                            basisUnits += share.units;
                        }
                    }
                } else {
                    let postSplitBasisUnits = 0;

                    for (const entry of split.postSplitBasisEntries) {
                        if (entry.day <= day) {
                            postSplitBasisUnits += entry.units;
                        }
                    }

                    basisUnits = (basisUnits - postSplitBasisUnits) * split.value + postSplitBasisUnits;
                }
            }

            return basisUnits;
        };

        const toSplitMovements = (
            entries: readonly LedgerUnitEntryInterface[],
            getPrice: (day: string) => PricePointInterface | null,
            baseInstrumentId: number,
            loader: {
                readonly syncRates?: SyncRangeRatesInterface;
                readonly rateOnDay: (instrumentId: number) => PriceLookupType;
                readonly hasDatedRate: (instrumentId: number) => PriceSeriesInterface['hasDatedRate'];
            } | null
        ) =>
            Effect.forEach(
                entries,
                Effect.fnUntraced(function* (entry) {
                    const units = convertFromMicroUnits(entry.amount);
                    const point = getPrice(entry.day);
                    const isAdjustment = entry.transactionType === TransactionTypeEnum.ADJUSTMENT;
                    const entryBaseId = entry.baseInstrumentId;
                    const hasCost =
                        !isAdjustment && isDefined(entryBaseId) && isDefined(entry.baseAmount) && entry.baseAmount !== 0 && units !== 0;
                    let costRate: number | null = null;
                    let isCostRateDated = false;

                    if (hasCost && isDefined(entryBaseId) && isDefined(point) && isDefined(loader)) {
                        const { syncRates } = loader;
                        const inSync =
                            isDefined(syncRates) &&
                            entry.day >= syncRates.fromDate &&
                            entry.day <= syncRates.toDate &&
                            syncRates.isPreloaded(entryBaseId) &&
                            syncRates.isPreloaded(baseInstrumentId);

                        costRate = inSync
                            ? syncRates.rate(entryBaseId, baseInstrumentId, entry.day)
                            : yield* loader.rateOnDay(entryBaseId)(entry.day);
                        isCostRateDated =
                            isDefined(costRate) &&
                            (inSync
                                ? isDefined(syncRates.datedRate(entryBaseId, baseInstrumentId, entry.day))
                                : yield* loader.hasDatedRate(entryBaseId)(entry.day, null));
                    }

                    const adjustedPrice = point?.price ?? null;
                    const unitPrice = isDefined(costRate)
                        ? Math.abs((convertFromMicroUnits(entry.baseAmount ?? 0) * costRate) / units)
                        : null;

                    return {
                        accountId: entry.accountId,
                        syncId: entry.syncId,
                        entryId: entry.entryId,
                        day: entry.day,
                        createdDay: formatUtcDay(entry.createdAt),
                        updatedDay: formatUtcDay(entry.updatedAt),
                        units,
                        isAdjustment,
                        unitPrice,
                        adjustedPrice,
                        isPriceSettled: !hasCost || (isCostRateDated && isDefined(adjustedPrice) && point?.isEstimated === false)
                    } satisfies AccountSplitMovementInterface;
                })
            );

        return {
            prepareSplitBasis,
            toCurrentBasis,
            toSplitMovements,
            loadSplitHoldings: Effect.fn('WealthSplitService.loadSplitHoldings')(function* (
                baseInstrumentId: number,
                accounts: readonly Pick<AccountEntityInterface, 'id' | 'instrumentId'>[]
            ) {
                const splits = yield* instrumentMarketEventRepository.findSplits([
                    ...new Set(accounts.map(account => account.instrumentId))
                ]);
                const holders = accounts.filter(account => splits.some(split => split.instrumentId === account.instrumentId));

                if (!isNotEmptyArray(holders)) {
                    return [];
                }

                const uniqueInstrumentIds = [...new Set(holders.map(account => account.instrumentId))];
                const { entries, refetches, instruments } = yield* Effect.all(
                    {
                        entries: accountBalanceRepository.getLedgerUnitEntries(holders.map(account => account.id)),
                        refetches: marketDataCoverageRepository.findUncompletedRefetches(uniqueInstrumentIds),
                        instruments: instrumentRepository.findByIds(uniqueInstrumentIds)
                    },
                    { concurrency: 'unbounded' }
                );
                const instrumentById = new Map(instruments.map(instrument => [instrument.id, instrument]));
                const pricedEntries = entries.filter(
                    entry =>
                        entry.transactionType !== TransactionTypeEnum.ADJUSTMENT &&
                        isDefined(entry.baseAmount) &&
                        entry.baseAmount !== 0 &&
                        splits.some(
                            split =>
                                split.eventDate > entry.day &&
                                holders.some(account => account.id === entry.accountId && account.instrumentId === split.instrumentId)
                        )
                );
                const priceDays = [...new Set(pricedEntries.map(entry => entry.day))].sort();
                const firstPriceDay = priceDays.at(0);
                const { seriesLoader, coveredUntilByPair } = yield* Effect.all(
                    {
                        seriesLoader: isDefined(firstPriceDay)
                            ? dailyValuationService.makeSeriesLoader(
                                  baseInstrumentId,
                                  firstPriceDay,
                                  priceDays.at(-1) ?? firstPriceDay,
                                  instruments
                              )
                            : Effect.succeed(null),
                        coveredUntilByPair: marketDataCoverageRepository.findCoveredUntilByPairs(
                            instruments.map(instrument => ({
                                instrumentId: instrument.id,
                                quoteInstrumentId: instrument.quoteInstrumentId ?? baseInstrumentId
                            }))
                        )
                    },
                    { concurrency: 'unbounded' }
                );

                return yield* Effect.forEach(
                    uniqueInstrumentIds,
                    Effect.fnUntraced(function* (instrumentId) {
                        const instrument = instrumentById.get(instrumentId);

                        if (!isDefined(instrument)) {
                            return [];
                        }

                        const instrumentHolders = holders.filter(account => account.instrumentId === instrumentId);
                        const holderIdSet = new Set(instrumentHolders.map(account => account.id));
                        const instrumentEntries = entries.filter(entry => holderIdSet.has(entry.accountId));
                        const instrumentPriceDays = priceDays.filter(day =>
                            pricedEntries.some(entry => entry.day === day && holderIdSet.has(entry.accountId))
                        );
                        const points =
                            isDefined(seriesLoader) && isNotEmptyArray(instrumentPriceDays)
                                ? yield* seriesLoader
                                      .load(instrument)
                                      .pipe(
                                          Effect.flatMap(series =>
                                              dailyValuationService
                                                  .resolveDays(series, instrumentPriceDays)
                                                  .pipe(
                                                      Effect.flatMap(resolved =>
                                                          Effect.forEach(Arr.zip(instrumentPriceDays, resolved), ([day, point]) =>
                                                              Effect.map(series.hasDatedRate(day, point.sourceDay), isDated =>
                                                                  isDated ? point : { ...point, isEstimated: true }
                                                              )
                                                          )
                                                      )
                                                  )
                                          )
                                      )
                                : [];
                        const sparsePrices = new Map(Arr.zip(instrumentPriceDays, points));
                        const movements = yield* toSplitMovements(
                            instrumentEntries,
                            day => sparsePrices.get(day) ?? null,
                            baseInstrumentId,
                            seriesLoader
                        );
                        const coveredUntil =
                            coveredUntilByPair.get(`${instrumentId}:${instrument.quoteInstrumentId ?? baseInstrumentId}`) ?? null;

                        return instrumentHolders.map((account): AccountSplitHoldingInterface => ({
                            accountId: account.id,
                            splits: splits.filter(split => split.instrumentId === instrumentId),
                            movements: movements
                                .filter(movement => movement.accountId === account.id)
                                .map(movement =>
                                    refetches.some(refetch => refetch.instrumentId === instrumentId && movement.day <= refetch.toDate)
                                        ? { ...movement, isPriceSettled: false }
                                        : movement
                                ),
                            coveredUntil
                        }));
                    }),
                    { concurrency: 'unbounded' }
                ).pipe(Effect.map(groups => groups.flat()));
            })
        };
    })
}) {
    static readonly layer = Layer.effect(WealthSplitService, WealthSplitService.make).pipe(
        Layer.provide([
            AccountBalanceRepository.layer,
            InstrumentRepository.layer,
            InstrumentMarketEventRepository.layer,
            MarketDataCoverageRepository.layer,
            DailyValuationService.layer
        ])
    );
}
