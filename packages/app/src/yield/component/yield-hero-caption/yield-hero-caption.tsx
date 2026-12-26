import { useLingui } from '@lingui/react/macro';
import { parseISO } from 'date-fns/parseISO';
import { use } from 'react';

import { isDefined } from '@rnw-community/shared';

import { useFormatDate } from '../../../i18n/hook/use-format-date.hook';
import { YIELD_GROUP_LABEL } from '../../constant/yield-group-label.constant';
import { YieldScreenContext } from '../../context/yield-screen.context';
import { YieldSelectionContext } from '../../context/yield-selection.context';
import { YieldChartModeEnum } from '../../enum/yield-chart-mode.enum';
import { useYieldDateLabels } from '../../hook/use-yield-date-labels.hook';
import { isYieldAwaitingFirstPayout } from '../../utils/is-yield-awaiting-first-payout.util';
import { YieldHeroCaptionText } from '../yield-hero-caption-text/yield-hero-caption-text';
import { YieldHeroPeriodCaption } from '../yield-hero-period-caption/yield-hero-period-caption';

import type { YieldBucketInterface, YieldSummaryInterface } from '@budgie/market';

interface Props {
    readonly summary: YieldSummaryInterface;
    readonly bucket: YieldBucketInterface | null;
}

export const YieldHeroCaption = ({ summary, bucket }: Props) => {
    const { t } = useLingui();
    const {
        screenKey: {
            key: { group },
            period
        },
        mode,
        rangeCaption
    } = use(YieldScreenContext);
    const { isPeriodCaption } = use(YieldSelectionContext);
    const { formatEarnedCaption } = useYieldDateLabels();
    const { formatDayAndMonthAndYear } = useFormatDate();

    if (isPeriodCaption && isDefined(period)) {
        return <YieldHeroPeriodCaption period={period} />;
    }

    const groupLabel = isDefined(group) ? t(YIELD_GROUP_LABEL[group]) : '';
    const throughDay = isDefined(bucket) ? formatDayAndMonthAndYear(parseISO(bucket.end)) : '';
    const earnedCaption = isDefined(bucket) ? formatEarnedCaption(bucket, summary.bucketUnit) : '';
    const rangeText = isYieldAwaitingFirstPayout(summary) ? t`Paid ${rangeCaption}` : t`Earned ${rangeCaption}`;
    const restingCaption = isDefined(group) ? `${groupLabel} ${rangeCaption}` : rangeText;
    const scrubCaption = mode === YieldChartModeEnum.RUNNING_TOTAL ? t`Earned through ${throughDay}` : earnedCaption;
    const caption = isDefined(bucket) ? scrubCaption : restingCaption;

    return <YieldHeroCaptionText>{caption}</YieldHeroCaptionText>;
};
