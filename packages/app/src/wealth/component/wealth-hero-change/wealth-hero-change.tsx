import { Text, useWindowDimensions } from 'react-native';

import { isDefined, isNotEmptyString } from '@rnw-community/shared';

import { INTRO_MAX_FONT_SIZE_MULTIPLIER } from '../../../@generic/constant/intro-max-font-size-multiplier.constant';
import { cn } from '../../../@generic/utils/cn.util';
import { useNetWorthHeroChange } from '../../hook/use-net-worth-hero-change.hook';
import { WealthSelector } from '../../selector/wealth.selector';

import type { NetWorthPointInterface } from '@budgie/market';

interface Props {
    readonly latestPoint: Pick<NetWorthPointInterface, 'day' | 'value' | 'isEstimated'>;
    readonly scrubbedPoint: Pick<NetWorthPointInterface, 'day' | 'value' | 'isEstimated'> | null;
    readonly basePoint: Pick<NetWorthPointInterface, 'day' | 'value' | 'isEstimated'> | null;
    readonly periodLabel: string;
    readonly sinceLabel: string;
}

const LINE_HEIGHT = 20;
const ACCESSIBILITY_FONT_SCALE = 1.35;

export const WealthHeroChange = ({ latestPoint, scrubbedPoint, basePoint, periodLabel, sinceLabel }: Props) => {
    const { fontScale } = useWindowDimensions();

    const shownPeriodLabel = isDefined(scrubbedPoint) ? sinceLabel : periodLabel;
    const { changeLabel, changeClassName, changeSuffix, accessibilityLabel } = useNetWorthHeroChange(
        latestPoint,
        scrubbedPoint,
        basePoint,
        shownPeriodLabel
    );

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
            minimumFontScale={0.65}
            maxFontSizeMultiplier={INTRO_MAX_FONT_SIZE_MULTIPLIER}
            accessibilityLabel={accessibilityLabel}
            accessibilityElementsHidden={isHidden}
            importantForAccessibility={importantForAccessibility}
            testID={WealthSelector.Change}
        >
            <Text className={changeClassName}>{changeLabel}</Text>
            {changeSuffix}
        </Text>
    );
};
