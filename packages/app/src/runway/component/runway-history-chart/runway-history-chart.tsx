import { useLingui } from '@lingui/react/macro';
import { parseISO } from 'date-fns/parseISO';
import { View } from 'react-native';

import { isDefined } from '@rnw-community/shared';

import { useI18nContext } from '../../../i18n/context/i18n.context';
import { findRunwaySpike } from '../../utils/find-runway-spike.util';
import { RunwayHistoryLegend } from '../runway-history-legend/runway-history-legend';
import { RunwayHistoryPlot } from '../runway-history-plot/runway-history-plot';
import { RunwayHistorySpikeNote } from '../runway-history-spike-note/runway-history-spike-note';
import { RunwaySection } from '../runway-section/runway-section';

import type { RunwaySeriesRowInterface } from '@budgie/contracts';

interface Props {
    readonly series: readonly RunwaySeriesRowInterface[];
    readonly burn: number;
}

export const RunwayHistoryChart = ({ series, burn }: Props) => {
    const { t } = useLingui();
    const { intl } = useI18nContext();

    const spike = findRunwaySpike(series, burn);
    const spikeNote = isDefined(spike) ? (
        <RunwayHistorySpikeNote spikeLabel={intl.formatDate(parseISO(spike.month), { month: 'short' })} expense={spike.expense} />
    ) : null;

    return (
        <RunwaySection title={t`Monthly history`} footnote={spikeNote}>
            <View className="gap-y-xl px-3xl pt-xl pb-3xl">
                <RunwayHistoryPlot series={series} burn={burn} />
                <RunwayHistoryLegend />
            </View>
        </RunwaySection>
    );
};
