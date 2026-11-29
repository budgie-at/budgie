import { YieldGroupEnum } from '@budgie/market';
import { useAtomValue } from '@effect/atom-react/Hooks';
import { useLingui } from '@lingui/react/macro';
import { use } from 'react';

import { isDefined, isNotEmptyString, isPositiveNumber } from '@rnw-community/shared';

import { useFormatPercent } from '../../i18n/hook/use-format-percent.hook';
import { defaultInstrumentAtom } from '../../settings/constants/settings-atoms.constant';
import { YieldScreenContext } from '../context/yield-screen.context';
import { YieldHeroLineKindEnum } from '../enum/yield-hero-line-kind.enum';
import { resolveYieldHeroLineKind } from '../utils/resolve-yield-hero-line-kind.util';

import { useYieldAmountLabel } from './use-yield-amount-label.hook';
import { useYieldRateText } from './use-yield-rate-text.hook';

import type { YieldBucketInterface, YieldSummaryInterface } from '@budgie/market';

export const useYieldHeroLineText = (summary: YieldSummaryInterface, bucket: YieldBucketInterface | null): string => {
    const { t } = useLingui();
    const { screenKey, symbol } = use(YieldScreenContext);
    const formatPercent = useFormatPercent();
    const formatAmount = useYieldAmountLabel();
    const rateText = useYieldRateText(summary.annualYield);
    const { symbol: baseSymbol } = useAtomValue(defaultInstrumentAtom);

    const bucketTax = bucket?.amounts[YieldGroupEnum.TAX] ?? 0;
    const kind = resolveYieldHeroLineKind({
        isScrubbing: isDefined(bucket),
        bucketTax,
        group: screenKey.key.group,
        rate: summary.annualYield.rate
    });
    const share = formatPercent(summary.share ?? 0);
    const net = formatAmount((bucket?.total ?? 0) - bucketTax, symbol);
    const amount = formatAmount(summary.baseEarned, baseSymbol);
    const baseEarned = isDefined(summary.displayInstrument) && isPositiveNumber(summary.baseEarned) ? t`≈ ${amount}` : '';
    const restingText = [baseEarned, rateText].filter(isNotEmptyString).join(' · ');
    const texts: Record<YieldHeroLineKindEnum, string> = {
        [YieldHeroLineKindEnum.SCRUB_NET]: t`${net} after tax`,
        [YieldHeroLineKindEnum.SCRUB_EMPTY]: '',
        [YieldHeroLineKindEnum.SHARE]: t`${share} of passive income`,
        [YieldHeroLineKindEnum.RATE]: restingText,
        [YieldHeroLineKindEnum.UNAVAILABLE]: restingText
    };

    return texts[kind];
};
