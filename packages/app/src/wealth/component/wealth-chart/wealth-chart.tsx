import { View } from 'react-native';

import { CurrencyMarketChart } from '../../../market-data/component/currency-market-chart/currency-market-chart';
import { MarketChartValueKindEnum } from '../../../market-data/enum/market-chart-value-kind.enum';
import { useMarketChartTimeline } from '../../../market-data/hook/use-market-chart-timeline.hook';
import { WealthSelector } from '../../selector/wealth.selector';
import { WealthChartStatus } from '../wealth-chart-status/wealth-chart-status';
import { WealthEstimateNote } from '../wealth-estimate-note/wealth-estimate-note';

import type { MarketChartPointInterface } from '../../../market-data/interface/market-chart-point.interface';

interface Props {
    readonly points: readonly MarketChartPointInterface[];
    readonly selectedIndex: number | null;
    readonly rangeLabel: string;
    readonly onScrub: (index: number | null) => void;
}

const MIN_CHART_POINTS = 2;

export const WealthChart = ({ points, selectedIndex, rangeLabel, onScrub }: Props) => {
    const { startLabel, endLabel } = useMarketChartTimeline(points.at(0), points.at(-1));

    if (points.length < MIN_CHART_POINTS) {
        return <WealthChartStatus pointCount={points.length} />;
    }

    return (
        <View>
            <CurrencyMarketChart
                prices={points}
                selectedIndex={selectedIndex}
                rangeLabel={rangeLabel}
                startLabel={startLabel}
                endLabel={endLabel}
                testID={WealthSelector.Chart}
                valueKind={MarketChartValueKindEnum.NET_WORTH}
                onScrub={onScrub}
            />

            {points.some(point => point.isEstimated === true) ? <WealthEstimateNote /> : null}
        </View>
    );
};
