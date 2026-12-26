import { YieldRangeEnum } from '@budgie/market';
import { useLingui } from '@lingui/react/macro';
import { use } from 'react';

import { isDefined } from '@rnw-community/shared';

import { YieldScreenContext } from '../context/yield-screen.context';

import { useYieldDateLabels } from './use-yield-date-labels.hook';

import type { YieldScrubComparisonInterface } from '../interface/yield-scrub-comparison.interface';
import type { YieldBucketUnitEnum } from '@budgie/market';

export const useYieldScrubCaption = (
    comparison: YieldScrubComparisonInterface | null,
    unit: YieldBucketUnitEnum,
    isFlat: boolean
): string => {
    const { t } = useLingui();
    const { screenKey } = use(YieldScreenContext);
    const { formatTick, formatPeriod } = useYieldDateLabels();

    const start = comparison?.previousStart;

    if (isDefined(start)) {
        const previousLabel =
            comparison?.isSeasonal === true ? formatTick({ start }, unit) : formatPeriod({ start, isInProgress: false }, unit);

        return isFlat ? t`about the same as ${previousLabel}` : t`vs ${previousLabel}`;
    }

    const isYear = screenKey.key.range === YieldRangeEnum.YEAR;

    if (isFlat) {
        return isYear ? t`about the same as this point last year` : t`about the same as this point last period`;
    }

    return isYear ? t`vs same point last year` : t`vs same point last period`;
};
