import { useLingui } from '@lingui/react/macro';

import { isDefined } from '@rnw-community/shared';

import { useFormatYieldRate } from './use-format-yield-rate.hook';

import type { YieldAnnualYieldInterface } from '@budgie/market';

export const useYieldPositionRateText = ({ rate, isEstimated }: Pick<YieldAnnualYieldInterface, 'rate' | 'isEstimated'>): string => {
    const { t } = useLingui();
    const formatRate = useFormatYieldRate();

    if (!isDefined(rate)) {
        return '';
    }

    const formattedRate = formatRate(rate);
    const approximate = isEstimated ? '≈ ' : '';

    return t`${approximate}${formattedRate} a year`;
};
