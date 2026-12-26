import { YieldGroupEnum, YieldRangeEnum } from '@budgie/market';
import { useAtomValue } from '@effect/atom-react/Hooks';
import { useLingui } from '@lingui/react/macro';
import { use } from 'react';

import { isDefined, isPositiveNumber } from '@rnw-community/shared';

import { resolveSmallAmountDecimalPlaces } from '../../../i18n/utils/resolve-small-amount-decimal-places.util';
import { defaultInstrumentAtom } from '../../../settings/constants/settings-atoms.constant';
import { YieldScreenContext } from '../../context/yield-screen.context';
import { useFormatYieldFigureAmount } from '../../hook/use-format-yield-figure-amount.hook';
import { useYieldSummary } from '../../hook/use-yield-summary.hook';
import { PassiveIncomeSelector } from '../../selector/passive-income.selector';
import { YieldBreakdownRow } from '../yield-breakdown-row/yield-breakdown-row';
import { YieldBreakdownSection } from '../yield-breakdown-section/yield-breakdown-section';

import type { YieldEstimatedFigureInterface } from '@budgie/market';

interface Props {
    readonly runRate: YieldEstimatedFigureInterface;
}

export const YieldBreakdownRunRate = ({ runRate }: Props) => {
    const { t } = useLingui();
    const { symbol } = useAtomValue(defaultInstrumentAtom);
    const formatAmount = useFormatYieldFigureAmount(symbol, resolveSmallAmountDecimalPlaces(runRate.value));
    const summary = useYieldSummary();
    const { screenKey } = use(YieldScreenContext);

    const amount = formatAmount(runRate.value);
    const distributions = isDefined(screenKey.key.group)
        ? 0
        : (summary?.groups.find(({ group }) => group === YieldGroupEnum.DISTRIBUTIONS)?.total ?? 0);
    const hasDistributions = isPositiveNumber(distributions);
    const isComparable = hasDistributions && screenKey.key.range === YieldRangeEnum.YEAR;

    const excludedText = t`Without distributions`;
    const comparableAmount = formatAmount((summary?.earned.value ?? 0) - distributions);
    const comparedText = isComparable ? `${excludedText}\n${t`${comparableAmount} in the last 12 months`}` : excludedText;
    const subtitle = hasDistributions ? comparedText : t`At today’s balances and rates`;

    return (
        <YieldBreakdownSection title={t`Outlook`}>
            <YieldBreakdownRow
                title={t`Next 12 months`}
                subtitle={subtitle}
                value={t`≈ ${amount}`}
                testID={PassiveIncomeSelector.RunRate}
            />
        </YieldBreakdownSection>
    );
};
