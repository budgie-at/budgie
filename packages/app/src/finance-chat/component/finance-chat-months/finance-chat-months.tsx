import { useAtomValue } from '@effect/atom-react/Hooks';
import { useLingui } from '@lingui/react/macro';
import { View } from 'react-native';

import { isPositiveNumber } from '@rnw-community/shared';

import { ChartLegend } from '../../../@generic/component/chart-legend/chart-legend';
import { RunwayHistoryPlot } from '../../../runway/component/runway-history-plot/runway-history-plot';
import { defaultInstrumentAtom } from '../../../settings/constants/settings-atoms.constant';
import { FinanceChatSelector } from '../../selector/finance-chat.selector';

import type { FinanceChatVisual, FinanceChatVisualKindEnum } from '@budgie/finance-chat';

interface Props {
    readonly visual: Extract<FinanceChatVisual, { readonly kind: FinanceChatVisualKindEnum.MONTHS }>;
}

export const FinanceChatMonths = ({ visual }: Props) => {
    const { months, average, symbol, showIncome } = visual;
    const { t } = useLingui();
    const defaultInstrument = useAtomValue(defaultInstrumentAtom);

    if (defaultInstrument.symbol !== symbol) {
        return null;
    }

    const series = showIncome ? months : months.map(({ month, expense }) => ({ month, expense, income: null }));
    const hasIncome = showIncome && months.some(month => isPositiveNumber(month.income));
    const legendItems = [
        { label: t`Expenses`, swatchClassName: 'h-2 w-2 rounded-xxs bg-primary' },
        ...(hasIncome ? [{ label: t`Income`, swatchClassName: 'h-2 w-2 rounded-xxs bg-primary/45' }] : []),
        { label: t`Average spend`, swatchClassName: 'h-px w-4 rounded-full bg-primary/60' }
    ];

    return (
        <View className="mt-[12px] gap-y-md" testID={FinanceChatSelector.Months}>
            <RunwayHistoryPlot series={series} burn={average} />
            <ChartLegend items={legendItems} />
        </View>
    );
};
