import { UserIconNameEnum } from '@budgie/contracts';
import { ReactNode } from 'react';
import { Text, useWindowDimensions, View } from 'react-native';

import { isDefined, isNotEmptyString } from '@rnw-community/shared';

import { CircleIcon } from '../../../@generic/component/circle-icon/circle-icon';
import { INTRO_MAX_FONT_SIZE_MULTIPLIER } from '../../../@generic/constant/intro-max-font-size-multiplier.constant';
import { MAX_CHROME_FONT_SIZE_MULTIPLIER } from '../../../@generic/constant/max-chrome-font-size-multiplier.constant';
import { ColorPaletteVariant } from '../../../@generic/type/color-palette-variant.type';
import { cn } from '../../../@generic/utils/cn.util';
import { COMPACT_HEIGHT } from '../../constant/compact-height.constant';

interface Props {
    readonly title: string;
    readonly description?: string;
    readonly icon?: UserIconNameEnum;
    readonly iconVariant?: ColorPaletteVariant;
    readonly badge?: ReactNode;
    readonly eyebrow?: string;
}

export const OnboardingStepIntro = ({ title, description, icon, iconVariant, badge, eyebrow }: Props) => {
    const { height } = useWindowDimensions();
    const iconMarginClassName = height <= COMPACT_HEIGHT ? 'mb-[16px]' : 'mb-3xl';
    const accentIcon =
        isDefined(icon) && isDefined(iconVariant) ? (
            <CircleIcon icon={icon} variant={iconVariant} size={56} iconSize={28} className={cn('rounded-3xl', iconMarginClassName)} />
        ) : null;
    const neutralIcon =
        isDefined(icon) && !isDefined(iconVariant) ? (
            <CircleIcon
                icon={icon}
                variant="secondary"
                size={48}
                iconSize={24}
                radius={24}
                border={false}
                className={cn('bg-surface-disc', iconMarginClassName)}
                iconClassName="text-primary"
            />
        ) : null;

    return (
        <View>
            {accentIcon}
            {neutralIcon}
            {isDefined(badge) ? <View className={iconMarginClassName}>{badge}</View> : null}

            {isNotEmptyString(eyebrow) ? (
                <Text
                    maxFontSizeMultiplier={MAX_CHROME_FONT_SIZE_MULTIPLIER}
                    className="text-secondary-foreground text-[13px] leading-[18px] font-semibold mb-xs text-left"
                >
                    {eyebrow}
                </Text>
            ) : null}

            <Text
                maxFontSizeMultiplier={INTRO_MAX_FONT_SIZE_MULTIPLIER}
                className="text-primary text-(length:--text-4xl) font-semibold tracking-tight text-left"
            >
                {title}
            </Text>

            {isNotEmptyString(description) ? (
                <Text
                    maxFontSizeMultiplier={INTRO_MAX_FONT_SIZE_MULTIPLIER}
                    className="text-secondary-foreground text-[15px] leading-[21px] mt-md text-left"
                >
                    {description}
                </Text>
            ) : null}
        </View>
    );
};
