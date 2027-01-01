import { InstrumentMarketEventTypeEnum } from '@budgie/contracts';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { isDefined, isEmptyArray, isNotEmptyArray } from '@rnw-community/shared';

import { formatUtcDay } from '../../@generic/utils/format-utc-day.util';
import { InstrumentDailyMarketPriceRepository } from '../repository/instrument-daily-market-price.repository';
import { InstrumentMarketEventRepository } from '../repository/instrument-market-event.repository';

import type { SplitType } from '../../wealth/type/split.type';
import type { MarketDataJobResultInterface } from '../interface/market-data-job-result.interface';
import type { InstrumentMarketDataJobEntityInterface } from '@budgie/contracts';

export class SplitPriceRescaleService extends Context.Service<SplitPriceRescaleService>()('@budgie/market/SplitPriceRescaleService', {
    make: Effect.gen(function* () {
        const instrumentDailyMarketPriceRepository = yield* InstrumentDailyMarketPriceRepository;
        const instrumentMarketEventRepository = yield* InstrumentMarketEventRepository;

        const findStoredSplits = (job: InstrumentMarketDataJobEntityInterface) =>
            Effect.map(instrumentMarketEventRepository.findSplits([job.instrumentId]), splits =>
                splits.filter(split => split.eventDate > job.fromDate)
            );

        const findMissedPrices = Effect.fnUntraced(function* (
            job: InstrumentMarketDataJobEntityInterface,
            prices: MarketDataJobResultInterface['prices'],
            splits: readonly SplitType[]
        ) {
            const fetchedDays = new Set(prices.map(({ priceDate }) => priceDate));
            const storedPrices = yield* instrumentDailyMarketPriceRepository.findInDateRange(
                job.instrumentId,
                job.quoteInstrumentId,
                job.fromDate,
                job.toDate
            );

            return storedPrices
                .filter(({ priceDate }) => !fetchedDays.has(priceDate))
                .flatMap(({ adjustedPrice, instrumentId, marketCap, price, priceDate, quoteInstrumentId, source, updatedAt, volume }) => {
                    const missedSplits = splits.filter(({ eventDate }) => eventDate > priceDate && eventDate > formatUtcDay(updatedAt));
                    const ratio = missedSplits.reduce((product, { value }) => product * value, 1);

                    return isEmptyArray(missedSplits)
                        ? []
                        : [
                              {
                                  instrumentId,
                                  quoteInstrumentId,
                                  priceDate,
                                  price: price / ratio,
                                  adjustedPrice: isDefined(adjustedPrice) ? adjustedPrice / ratio : null,
                                  marketCap,
                                  volume,
                                  source
                              }
                          ];
                });
        });

        return {
            isSplitRefetch: (job: InstrumentMarketDataJobEntityInterface) =>
                Effect.map(findStoredSplits(job), splits => job.isRefetch && isNotEmptyArray(splits)),
            rescaleMissedPrices: Effect.fn('SplitPriceRescaleService.rescaleMissedPrices')(function* (
                job: InstrumentMarketDataJobEntityInterface,
                { events = [], prices }: Pick<MarketDataJobResultInterface, 'events' | 'prices'>
            ) {
                const storedSplits = yield* findStoredSplits(job);
                const newSplits = events.filter(
                    event =>
                        event.type === InstrumentMarketEventTypeEnum.SPLIT &&
                        event.eventDate > job.fromDate &&
                        !storedSplits.some(stored => stored.eventDate === event.eventDate)
                );
                const splits = [...storedSplits, ...newSplits];
                const isEverySplitKnown =
                    (job.isRefetch && isNotEmptyArray(storedSplits)) ||
                    (isDefined(job.lockedAt) && job.toDate >= formatUtcDay(job.lockedAt));
                const isRescaled = isEverySplitKnown && isNotEmptyArray(splits) && isNotEmptyArray(prices);

                return {
                    latestSplitDay: splits
                        .map(split => split.eventDate)
                        .sort()
                        .at(-1),
                    rescaledPrices: isRescaled ? yield* findMissedPrices(job, prices, splits) : []
                };
            })
        };
    })
}) {
    static readonly layer = Layer.effect(SplitPriceRescaleService, SplitPriceRescaleService.make).pipe(
        Layer.provide([InstrumentDailyMarketPriceRepository.layer, InstrumentMarketEventRepository.layer])
    );
}
