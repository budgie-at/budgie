import { convertFromMicroUnits } from '@budgie/contracts';
import { useAtomValue } from '@effect/atom-react/Hooks';
import { plural } from '@lingui/core/macro';
import { useLingui } from '@lingui/react/macro';

import { HeroFigure } from '../../../@generic/component/hero-figure/hero-figure';
import { useFormatDigits } from '../../../i18n/hook/use-format-digits.hook';
import { defaultInstrumentAtom } from '../../../settings/constants/settings-atoms.constant';
import { RunwaySelector } from '../../runway.selector';
import { splitRunwayDuration } from '../../utils/split-runway-duration.util';

import type { RunwayComputationInterface } from '../../interface/runway-computation.interface';

interface Props {
    readonly computation: RunwayComputationInterface;
}

export const RunwayVerdictFigure = ({ computation }: Props) => {
    const { t } = useLingui();
    const defaultInstrument = useAtomValue(defaultInstrumentAtom);
    const formatWholeDigits = useFormatDigits(0);

    const { isPositive, net, runwayMonths } = computation;
    const netAmount = convertFromMicroUnits(net);
    const { isInYears, value: duration } = splitRunwayDuration(runwayMonths ?? 0);
    const durationPrefix = isInYears ? t({ message: 'Over', context: 'runway duration' }) : '≈';
    const durationUnit = isInYears
        ? t({ message: plural(duration, { one: 'year left', other: 'years left' }) })
        : t({ message: plural(duration, { one: 'month left', other: 'months left' }) });
    const figureProps = isPositive
        ? {
              amount: netAmount,
              currencySymbol: defaultInstrument.symbol,
              prefix: '+',
              decimalPlaces: 0,
              unit: t`per month`,
              testID: RunwaySelector.VerdictFigure(`+${formatWholeDigits(netAmount, defaultInstrument.symbol)}`)
          }
        : {
              amount: duration,
              currencySymbol: '',
              prefix: durationPrefix,
              decimalPlaces: 0,
              unit: durationUnit,
              testID: RunwaySelector.VerdictFigure(`${durationPrefix} ${formatWholeDigits(duration)}`)
          };

    return <HeroFigure variant="primary" {...figureProps} />;
};
