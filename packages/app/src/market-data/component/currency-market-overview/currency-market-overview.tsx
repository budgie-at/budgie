import { useAtomValue } from '@effect/atom-react/Hooks';
import { useLingui } from '@lingui/react/macro';
import { format } from 'date-fns/format';
import { parseISO } from 'date-fns/parseISO';
import { subDays } from 'date-fns/subDays';
import { useState } from 'react';
import { View } from 'react-native';

import { isDefined, isNotEmptyArray } from '@rnw-community/shared';

import { defaultInstrumentIdAtom } from '../../../settings/constants/settings-atoms.constant';
import { MarketChartRangeEnum } from '../../enum/market-chart-range.enum';
import { useInstrumentMarketDataProgressQuery } from '../../query/use-instrument-market-data-progress.query';
import { CurrencyMarketRangeControl } from '../currency-market-range-control/currency-market-range-control';
import { CurrencyMarketScrubDisplay } from '../currency-market-scrub-display/currency-market-scrub-display';

import type { InstrumentDailyMarketPriceEntityInterface, InstrumentEntityInterface } from '@budgie/contracts';
import type { SharedValue } from 'react-native-reanimated';

interface Props {
    readonly instrument: Pick<InstrumentEntityInterface, 'id' | 'code' | 'quoteInstrumentId'>;
    readonly prices: readonly InstrumentDailyMarketPriceEntityInterface[];
    readonly priceBottom: SharedValue<number>;
}

const DAY_FORMAT = 'yyyy-MM-dd';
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
    const [rangeVersion, setRangeVersion] = useState(0);

    const handleRangeChange = (nextRange: MarketChartRangeEnum) => {
        setRange(nextRange);
        setRangeVersion(previous => previous + 1);
    };

    const latestPrice = prices.at(-1);
    const cutoffDate = isDefined(latestPrice) ? format(subDays(parseISO(latestPrice.priceDate), RANGE_DAYS[range]), DAY_FORMAT) : null;
    const rangePrices = isDefined(cutoffDate) ? prices.filter(price => price.priceDate >= cutoffDate) : [];
    const rangeLabels: Record<MarketChartRangeEnum, string> = {
        [MarketChartRangeEnum.WEEK]: t`Past week`,
        [MarketChartRangeEnum.MONTH]: t`Past month`,
        [MarketChartRangeEnum.THREE_MONTHS]: t`Past 3 months`,
        [MarketChartRangeEnum.YEAR]: t`Past year`
    };
    const hasPriceHistory = isNotEmptyArray(prices);

    return (
        <View>
            <CurrencyMarketScrubDisplay
                instrumentCode={instrument.code}
                rangeVersion={rangeVersion}
                rangeLabel={rangeLabels[range]}
                rangePrices={rangePrices}
                latestPrice={latestPrice}
                priceBottom={priceBottom}
                progress={progress}
            />

            <View className="mt-xl">
                <CurrencyMarketRangeControl value={range} disabled={!hasPriceHistory} onChange={handleRangeChange} />
            </View>
        </View>
    );
};
