import { CurrencyMarketChart } from '../../../market-data/component/currency-market-chart/currency-market-chart';
import { MarketChartValueKindEnum } from '../../../market-data/enum/market-chart-value-kind.enum';
import { useMarketChartTimeline } from '../../../market-data/hook/use-market-chart-timeline.hook';
import { MIN_CHART_POINTS } from '../../constant/min-chart-points.constant';
import { WealthSelector } from '../../selector/wealth.selector';
import { WealthChartStatus } from '../wealth-chart-status/wealth-chart-status';

import type { MarketChartPointInterface } from '../../../market-data/interface/market-chart-point.interface';
import type { WealthHistoryStatusEnum } from '../../enum/wealth-history-status.enum';

interface Props {
    readonly points: readonly MarketChartPointInterface[];
    readonly selectedIndex: number | null;
    readonly rangeLabel: string;
    readonly historyStatus: WealthHistoryStatusEnum;
    readonly onScrub: (index: number | null) => void;
}

export const WealthChart = ({ points, selectedIndex, rangeLabel, historyStatus, onScrub }: Props) => {
    const { startLabel, endLabel } = useMarketChartTimeline(points.at(0), points.at(-1));

    if (points.length < MIN_CHART_POINTS) {
        return <WealthChartStatus historyStatus={historyStatus} />;
    }

    return (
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
    );
};
