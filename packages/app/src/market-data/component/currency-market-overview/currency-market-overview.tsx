import { useAtomValue } from '@effect/atom-react/Hooks';
import { useLingui } from '@lingui/react/macro';
import { differenceInCalendarDays } from 'date-fns/differenceInCalendarDays';
import { parseISO } from 'date-fns/parseISO';
import { useState } from 'react';
import { View } from 'react-native';

import { isDefined, isNotEmptyArray } from '@rnw-community/shared';

import { defaultInstrumentIdAtom } from '../../../settings/constants/settings-atoms.constant';
import { MIN_CHART_POINTS } from '../../constant/min-chart-points.constant';
import { MarketChartRangeEnum } from '../../enum/market-chart-range.enum';
import { useMarketChartTimeline } from '../../hook/use-market-chart-timeline.hook';
import { useInstrumentMarketDataProgressQuery } from '../../query/use-instrument-market-data-progress.query';
import { isMarketHistoryLoading } from '../../utils/is-market-history-loading.util';
import { CurrencyMarketChartStatus } from '../currency-market-chart-status/currency-market-chart-status';
import { CurrencyMarketChart } from '../currency-market-chart/currency-market-chart';
import { CurrencyMarketPageSelector } from '../currency-market-page/currency-market-page.selector';
import { CurrencyMarketPriceHero } from '../currency-market-price-hero/currency-market-price-hero';
import { CurrencyMarketRangeControl } from '../currency-market-range-control/currency-market-range-control';

import type { InstrumentDailyMarketPriceEntityInterface, InstrumentEntityInterface } from '@budgie/contracts';
import type { SharedValue } from 'react-native-reanimated';

interface Props {
    readonly instrument: Pick<InstrumentEntityInterface, 'id' | 'code' | 'quoteInstrumentId'>;
    readonly prices: readonly InstrumentDailyMarketPriceEntityInterface[];
    readonly priceBottom: SharedValue<number>;
}

const RANGE_DAYS: Record<MarketChartRangeEnum, number> = {
    [MarketChartRangeEnum.WEEK]: 7,
    [MarketChartRangeEnum.MONTH]: 30,
    [MarketChartRangeEnum.THREE_MONTHS]: 90,
    [MarketChartRangeEnum.YEAR]: 365
};

export const CurrencyMarketOverview = ({ instrument, prices, priceBottom }: Props) => {
    const { t } = useLingui();
    const defaultInstrumentId = useAtomValue(defaultInstrumentIdAtom);
    const progress = useInstrumentMarketDataProgressQuery(instrument.id, instrument.quoteInstrumentId ?? defaultInstrumentId);
    const [range, setRange] = useState(MarketChartRangeEnum.MONTH);
    const [scrubIndex, setScrubIndex] = useState<number | null>(null);

    const latestPrice = prices.at(-1);
    const rangePrices = isDefined(latestPrice)
        ? prices.filter(price => differenceInCalendarDays(parseISO(latestPrice.priceDate), parseISO(price.priceDate)) <= RANGE_DAYS[range])
        : [];
    const scrubbedPrice = isDefined(scrubIndex) ? (rangePrices.at(scrubIndex) ?? null) : null;
    const rangeLabels: Record<MarketChartRangeEnum, string> = {
        [MarketChartRangeEnum.WEEK]: t`Past week`,
        [MarketChartRangeEnum.MONTH]: t`Past month`,
        [MarketChartRangeEnum.THREE_MONTHS]: t`Past 3 months`,
        [MarketChartRangeEnum.YEAR]: t`Past year`
    };
    const sparklineTestID = CurrencyMarketPageSelector.Sparkline(instrument.code);
    const hasPriceHistory = isNotEmptyArray(prices);
    const { startLabel, endLabel } = useMarketChartTimeline(rangePrices.at(0), latestPrice);

    const handleRangeChange = (nextRange: MarketChartRangeEnum) => {
        setScrubIndex(null);
        setRange(nextRange);
    };

    return (
        <View>
            <CurrencyMarketPriceHero
                instrumentCode={instrument.code}
                latestPrice={latestPrice}
                scrubbedPrice={scrubbedPrice}
                basePrice={rangePrices.at(0)?.price ?? null}
                priceBottom={priceBottom}
                isHistoryLoading={isMarketHistoryLoading(progress)}
                rangeLabel={rangeLabels[range]}
                rangeStartDate={rangePrices.at(0)?.priceDate ?? null}
            />

            <View className="mt-3xl">
                {rangePrices.length >= MIN_CHART_POINTS ? (
                    <CurrencyMarketChart
                        prices={rangePrices}
                        selectedIndex={scrubIndex}
                        rangeLabel={rangeLabels[range]}
                        startLabel={startLabel}
                        endLabel={endLabel}
                        testID={sparklineTestID}
                        onScrub={setScrubIndex}
                    />
                ) : (
                    <CurrencyMarketChartStatus progress={progress} testID={sparklineTestID} />
                )}
            </View>

            <View className="mt-xl">
                <CurrencyMarketRangeControl value={range} disabled={!hasPriceHistory} onChange={handleRangeChange} />
            </View>
        </View>
    );
};
