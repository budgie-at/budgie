import { Text, View } from 'react-native';

import { isDefined } from '@rnw-community/shared';

import { TITLE_MAX_FONT_SIZE_MULTIPLIER } from '../../constant/title-max-font-size-multiplier.constant';
import { cn } from '../../utils/cn.util';

import type { ReactNode } from 'react';

interface Props {
    readonly title: string;
    readonly numberOfLines?: number;
    readonly leading?: ReactNode;
    readonly maxFontSizeMultiplier?: number;
}

export const GroupedListSectionTitle = ({
    title,
    numberOfLines,
    leading,
    maxFontSizeMultiplier = TITLE_MAX_FONT_SIZE_MULTIPLIER
}: Props) => {
    const hasLeading = isDefined(leading);
    const spacingClassName = hasLeading ? 'shrink' : 'px-3xl pb-md';
    const titleText = (
        <Text
            className={cn('text-secondary-foreground text-[15px] font-semibold', spacingClassName)}
            accessibilityRole="header"
            numberOfLines={numberOfLines}
            adjustsFontSizeToFit={isDefined(numberOfLines)}
            minimumFontScale={0.8}
            maxFontSizeMultiplier={maxFontSizeMultiplier}
        >
            {title}
        </Text>
    );

    return hasLeading ? (
        <View className="flex-row items-center gap-x-sm px-3xl pb-md">
            {leading}
            {titleText}
        </View>
    ) : (
        titleText
    );
};
