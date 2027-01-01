import { convertFromMicroUnits } from '@budgie/contracts';
import { useAtomValue } from '@effect/atom-react/Hooks';
import { useLingui } from '@lingui/react/macro';

import { isDefined } from '@rnw-community/shared';

import { HeroFigure } from '../../../@generic/component/hero-figure/hero-figure';
import { useFormatDigits } from '../../../i18n/hook/use-format-digits.hook';
import { defaultInstrumentAtom } from '../../../settings/constants/settings-atoms.constant';
import { RunwaySelector } from '../../runway.selector';

import type { RunwayComputationInterface } from '../../interface/runway-computation.interface';

interface Props {
    readonly computation: RunwayComputationInterface;
}

export const RunwayVerdictFigure = ({ computation }: Props) => {
    const { t } = useLingui();
    const defaultInstrument = useAtomValue(defaultInstrumentAtom);
    const formatWholeDigits = useFormatDigits(0);

    const { isPositive, net, runwayMonths } = computation;
    const netAmount = Math.abs(convertFromMicroUnits(net));
    const monthsLeft = Math.round(runwayMonths ?? 0);
    const netPrefix = isPositive ? '+' : '−';
    const figureProps = isDefined(runwayMonths)
        ? {
              amount: monthsLeft,
              currencySymbol: '',
              prefix: '≈',
              decimalPlaces: 0,
              unit: t`months left`,
              testID: RunwaySelector.VerdictFigure(`≈ ${formatWholeDigits(monthsLeft)}`)
          }
        : {
              amount: netAmount,
              currencySymbol: defaultInstrument.symbol,
              prefix: netPrefix,
              decimalPlaces: 0,
              unit: t`per month`,
              testID: RunwaySelector.VerdictFigure(`${netPrefix}${formatWholeDigits(netAmount, defaultInstrument.symbol)}`)
          };

    return <HeroFigure variant="primary" {...figureProps} />;
};
