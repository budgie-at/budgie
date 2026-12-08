import { useLingui } from '@lingui/react/macro';
import { parseISO } from 'date-fns/parseISO';
import { Text, useWindowDimensions } from 'react-native';

import { isDefined, isNotEmptyString } from '@rnw-community/shared';

import { INTRO_MAX_FONT_SIZE_MULTIPLIER } from '../../../@generic/constant/intro-max-font-size-multiplier.constant';
import { cn } from '../../../@generic/utils/cn.util';
import { useFormatDate } from '../../../i18n/hook/use-format-date.hook';
import { useNetWorthHeroChange } from '../../hook/use-net-worth-hero-change.hook';
import { WealthSelector } from '../../selector/wealth.selector';

import type { NetWorthPointInterface } from '@budgie/market';

interface Props {
    readonly latestPoint: Pick<NetWorthPointInterface, 'day' | 'value' | 'isEstimated'>;
    readonly scrubbedPoint: Pick<NetWorthPointInterface, 'day' | 'value' | 'isEstimated'> | null;
    readonly basePoint: Pick<NetWorthPointInterface, 'day' | 'value' | 'isEstimated'> | null;
    readonly rangeLabel: string;
    readonly rangeStartDay: string | null;
}

const LINE_HEIGHT = 20;
const ACCESSIBILITY_FONT_SCALE = 1.35;

export const WealthHeroChange = ({ latestPoint, scrubbedPoint, basePoint, rangeLabel, rangeStartDay }: Props) => {
    const { t } = useLingui();
    const { fontScale } = useWindowDimensions();
    const { formatMonthAndDayAndOptionalYear } = useFormatDate();

    const firstDay = basePoint?.day ?? null;
    const fromLabel = isDefined(firstDay) ? formatMonthAndDayAndOptionalYear(parseISO(firstDay)) : '';
    const isPartialRange = isDefined(firstDay) && (!isDefined(rangeStartDay) || firstDay > rangeStartDay);
    const periodLabel = (isPartialRange ? t`Since ${fromLabel}` : rangeLabel).replaceAll(' ', '\u00A0');
    const { changeLabel, changeClassName, changeSuffix } = useNetWorthHeroChange(latestPoint, scrubbedPoint, basePoint, periodLabel);

    const lineCount = fontScale >= ACCESSIBILITY_FONT_SCALE ? 2 : 1;
    const reservedHeight = { minHeight: lineCount * LINE_HEIGHT * Math.min(Math.max(fontScale, 1), INTRO_MAX_FONT_SIZE_MULTIPLIER) };
    const isHidden = !isDefined(basePoint) || !isNotEmptyString(changeSuffix);
    const visibilityClassName = isHidden ? 'opacity-0' : '';
    const importantForAccessibility = isHidden ? 'no-hide-descendants' : 'auto';

    return (
        <Text
            className={cn('text-secondary-foreground text-[15px] leading-[20px] font-semibold tabular-nums', visibilityClassName)}
            style={reservedHeight}
            numberOfLines={lineCount}
            adjustsFontSizeToFit
            minimumFontScale={0.8}
            maxFontSizeMultiplier={INTRO_MAX_FONT_SIZE_MULTIPLIER}
            accessibilityElementsHidden={isHidden}
            importantForAccessibility={importantForAccessibility}
            testID={WealthSelector.Change}
        >
            <Text className={changeClassName}>{changeLabel}</Text>
            {changeSuffix}
        </Text>
    );
};
