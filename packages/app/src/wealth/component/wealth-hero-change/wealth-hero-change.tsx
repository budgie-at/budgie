import { useLingui } from '@lingui/react/macro';
import { parseISO } from 'date-fns/parseISO';
import { Text } from 'react-native';

import { isDefined } from '@rnw-community/shared';

import { TITLE_MAX_FONT_SIZE_MULTIPLIER } from '../../../@generic/constant/title-max-font-size-multiplier.constant';
import { cn } from '../../../@generic/utils/cn.util';
import { useFormatDate } from '../../../i18n/hook/use-format-date.hook';
import { useMarketPriceHeroSuffix } from '../../../market-data/hook/use-market-price-hero-suffix.hook';
import { useNetWorthHeroChange } from '../../hook/use-net-worth-hero-change.hook';
import { WealthSelector } from '../../selector/wealth.selector';

import type { NetWorthPointInterface } from '@budgie/market';

interface Props {
    readonly latestPoint: Pick<NetWorthPointInterface, 'day' | 'value' | 'isEstimated'>;
    readonly scrubbedPoint: Pick<NetWorthPointInterface, 'day' | 'value' | 'isEstimated'> | null;
    readonly basePoint: Pick<NetWorthPointInterface, 'day' | 'value'> | null;
    readonly rangeLabel: string;
    readonly rangeStartDay: string | null;
}

export const WealthHeroChange = ({ latestPoint, scrubbedPoint, basePoint, rangeLabel, rangeStartDay }: Props) => {
    const { t } = useLingui();
    const { formatMonthAndDayAndOptionalYear } = useFormatDate();

    const point = scrubbedPoint ?? latestPoint;
    const firstDay = basePoint?.day ?? null;
    const fromLabel = isDefined(firstDay) ? formatMonthAndDayAndOptionalYear(parseISO(firstDay)) : '';
    const isPartialRange = isDefined(firstDay) && (!isDefined(rangeStartDay) || firstDay > rangeStartDay);
    const periodLabel = isPartialRange ? t`Since ${fromLabel}` : rangeLabel;
    const { suffixLabel } = useMarketPriceHeroSuffix(latestPoint.day, scrubbedPoint?.day, periodLabel, firstDay);
    const { changeLabel, changeClassName } = useNetWorthHeroChange(point.value, basePoint?.value ?? point.value);

    const changeSuffix = point.isEstimated ? `${suffixLabel} · ${t`Estimated`}` : suffixLabel;
    const isHidden = !isDefined(basePoint);
    const visibilityClassName = isHidden ? 'opacity-0' : '';
    const importantForAccessibility = isHidden ? 'no-hide-descendants' : 'auto';

    return (
        <Text
            className={cn('text-secondary-foreground text-[15px] leading-[20px] font-semibold tabular-nums', visibilityClassName)}
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.6}
            maxFontSizeMultiplier={TITLE_MAX_FONT_SIZE_MULTIPLIER}
            accessibilityElementsHidden={isHidden}
            importantForAccessibility={importantForAccessibility}
            testID={WealthSelector.Change}
        >
            <Text className={changeClassName}>{changeLabel}</Text>
            {changeSuffix}
        </Text>
    );
};
