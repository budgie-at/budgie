import { useState } from 'react';
import { View } from 'react-native';

import { isDefined } from '@rnw-community/shared';

import { MIN_CHART_POINTS } from '../../constant/min-chart-points.constant';
import { useMarketChartTimeline } from '../../hook/use-market-chart-timeline.hook';
import { isMarketHistoryLoading } from '../../utils/is-market-history-loading.util';
import { CurrencyMarketChartStatus } from '../currency-market-chart-status/currency-market-chart-status';
import { CurrencyMarketChart } from '../currency-market-chart/currency-market-chart';
import { CurrencyMarketPageSelector } from '../currency-market-page/currency-market-page.selector';
import { CurrencyMarketPriceHero } from '../currency-market-price-hero/currency-market-price-hero';

import type { useInstrumentMarketDataProgressQuery } from '../../query/use-instrument-market-data-progress.query';
import type { InstrumentDailyMarketPriceEntityInterface } from '@budgie/contracts';
import type { SharedValue } from 'react-native-reanimated';

interface Props {
    readonly instrumentCode: string;
    readonly rangeVersion: number;
    readonly rangeLabel: string;
    readonly rangePrices: readonly InstrumentDailyMarketPriceEntityInterface[];
    readonly latestPrice: InstrumentDailyMarketPriceEntityInterface | undefined;
    readonly priceBottom: SharedValue<number>;
    readonly progress: ReturnType<typeof useInstrumentMarketDataProgressQuery>;
}

export const CurrencyMarketScrubDisplay = ({
    instrumentCode,
    rangeVersion,
    rangeLabel,
    rangePrices,
    latestPrice,
    priceBottom,
    progress
}: Props) => {
    const [selectedIndex, setSelectedIndex] = useState<number | null>(null);
    const [selectedVersion, setSelectedVersion] = useState(rangeVersion);

    const scrubIndex = selectedVersion === rangeVersion ? selectedIndex : null;
    const scrubbedPrice = isDefined(scrubIndex) ? (rangePrices.at(scrubIndex) ?? null) : null;
    const sparklineTestID = CurrencyMarketPageSelector.Sparkline(instrumentCode);
    const { startLabel, endLabel } = useMarketChartTimeline(rangePrices.at(0), latestPrice);

    const handleScrub = (index: number | null) => {
        setSelectedVersion(rangeVersion);
        setSelectedIndex(index);
    };

    return (
        <>
            <CurrencyMarketPriceHero
                instrumentCode={instrumentCode}
                latestPrice={latestPrice}
                scrubbedPrice={scrubbedPrice}
                basePrice={rangePrices.at(0)?.price ?? null}
                priceBottom={priceBottom}
                isHistoryLoading={isMarketHistoryLoading(progress)}
                rangeLabel={rangeLabel}
                rangeStartDate={rangePrices.at(0)?.priceDate ?? null}
            />

            <View className="mt-3xl">
                {rangePrices.length >= MIN_CHART_POINTS ? (
                    <CurrencyMarketChart
                        prices={rangePrices}
                        selectedIndex={scrubIndex}
                        rangeLabel={rangeLabel}
                        startLabel={startLabel}
                        endLabel={endLabel}
                        testID={sparklineTestID}
                        onScrub={handleScrub}
                    />
                ) : (
                    <CurrencyMarketChartStatus progress={progress} testID={sparklineTestID} />
                )}
            </View>
        </>
    );
};
