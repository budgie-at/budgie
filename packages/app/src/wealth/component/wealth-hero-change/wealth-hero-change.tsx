import { Text, View, useWindowDimensions } from 'react-native';

import { isDefined, isNotEmptyString } from '@rnw-community/shared';

import { FOOTNOTE_MAX_FONT_SIZE_MULTIPLIER } from '../../../@generic/constant/footnote-max-font-size-multiplier.constant';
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
const FOOTNOTE_LINE_HEIGHT = 18;
const ACCESSIBILITY_FONT_SCALE = 1.35;
const TEXT_CLASSNAME = 'text-secondary-foreground text-[15px] leading-[20px] tabular-nums';
const AMOUNT_CLASSNAME = 'font-semibold';
const FOOTNOTE_CLASSNAME = 'text-secondary-foreground text-[13px] leading-[18px]';

export const WealthHeroChange = ({ latestPoint, scrubbedPoint, basePoint, periodLabel, sinceLabel }: Props) => {
    const { fontScale } = useWindowDimensions();

    const shownPeriodLabel = isDefined(scrubbedPoint) ? sinceLabel : periodLabel;
    const { changeLabel, changeClassName, changeSuffix, accessibilityLabel } = useNetWorthHeroChange(
        latestPoint,
        scrubbedPoint,
        basePoint,
        shownPeriodLabel
    );

    const isStacked = fontScale >= ACCESSIBILITY_FONT_SCALE;
    const footnoteHeight = isStacked ? FOOTNOTE_LINE_HEIGHT * Math.min(fontScale, FOOTNOTE_MAX_FONT_SIZE_MULTIPLIER) : 0;
    const reservedHeight = { minHeight: LINE_HEIGHT * Math.min(Math.max(fontScale, 1), INTRO_MAX_FONT_SIZE_MULTIPLIER) + footnoteHeight };
    const isHidden = !isDefined(basePoint) || !isNotEmptyString(changeSuffix);
    const visibilityClassName = isHidden ? 'opacity-0' : '';
    const importantForAccessibility = isHidden ? 'no-hide-descendants' : 'auto';
    const lineProps = {
        numberOfLines: 1,
        adjustsFontSizeToFit: true,
        minimumFontScale: 0.65,
        maxFontSizeMultiplier: INTRO_MAX_FONT_SIZE_MULTIPLIER
    } as const;

    const content = isStacked ? (
        <>
            <Text {...lineProps} className={cn(TEXT_CLASSNAME, AMOUNT_CLASSNAME, changeClassName)}>
                {changeLabel}
            </Text>
            <Text {...lineProps} maxFontSizeMultiplier={FOOTNOTE_MAX_FONT_SIZE_MULTIPLIER} className={FOOTNOTE_CLASSNAME}>
                {changeSuffix}
            </Text>
        </>
    ) : (
        <Text {...lineProps} className={TEXT_CLASSNAME}>
            <Text className={cn(AMOUNT_CLASSNAME, changeClassName)}>{changeLabel}</Text> {changeSuffix}
        </Text>
    );

    return (
        <View
            className={visibilityClassName}
            style={reservedHeight}
            accessible
            accessibilityLabel={accessibilityLabel}
            accessibilityElementsHidden={isHidden}
            importantForAccessibility={importantForAccessibility}
            testID={WealthSelector.Change}
        >
            {content}
        </View>
    );
};
