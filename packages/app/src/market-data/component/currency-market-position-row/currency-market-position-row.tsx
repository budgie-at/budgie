import { Text, View } from 'react-native';

import { isNotEmptyString } from '@rnw-community/shared';

import { GroupedListRow } from '../../../@generic/component/grouped-list-row/grouped-list-row';
import { ProtectedText } from '../../../@generic/component/protected-text/protected-text';
import { MISSING_VALUE_LABEL } from '../../../@generic/constant/missing-value-label.constant';
import { PROTECTED_AMOUNT_CLASSNAME } from '../../../@generic/constant/protected-amount-class-name.constant';
import { PROTECTED_HERO_PLACEHOLDER } from '../../../@generic/constant/protected-hero-placeholder.constant';
import { ROW_MAX_FONT_SIZE_MULTIPLIER } from '../../../@generic/constant/row-max-font-size-multiplier.constant';
import { TITLE_MAX_FONT_SIZE_MULTIPLIER } from '../../../@generic/constant/title-max-font-size-multiplier.constant';
import { useIsAmountProtected } from '../../../@generic/hook/use-is-amount-protected.hook';
import { cn } from '../../../@generic/utils/cn.util';

interface Props {
    readonly label: string;
    readonly value: string;
    readonly valueClassName: string;
    readonly testID: string;
    readonly subtitle?: string | null;
    readonly subtitleTestID?: string;
    readonly accessibilityStatus?: string | null;
    readonly maxFontSizeMultiplier?: number;
}

export const CurrencyMarketPositionRow = ({
    label,
    value,
    valueClassName,
    testID,
    subtitle,
    subtitleTestID,
    accessibilityStatus,
    maxFontSizeMultiplier = ROW_MAX_FONT_SIZE_MULTIPLIER
}: Props) => {
    const isAmountProtected = useIsAmountProtected();

    const isValueMissing = value === MISSING_VALUE_LABEL;
    const isValueMasked = isAmountProtected && !isValueMissing;
    const amountClassName = isValueMasked ? PROTECTED_AMOUNT_CLASSNAME : valueClassName;
    const placeholderText = isValueMissing ? MISSING_VALUE_LABEL : PROTECTED_HERO_PLACEHOLDER;
    const pressableProps =
        isNotEmptyString(accessibilityStatus) || isValueMasked
            ? {
                  accessible: true,
                  accessibilityLabel: [label, isValueMasked || isValueMissing ? '' : value, subtitle, accessibilityStatus]
                      .filter(isNotEmptyString)
                      .join(', ')
              }
            : {};

    return (
        <GroupedListRow
            testID={testID}
            pressableProps={pressableProps}
            title={
                <View className="min-h-[32px] justify-center gap-y-xxs">
                    <View className="flex-row flex-wrap items-center justify-between gap-x-xl">
                        <Text className="text-primary text-[17px]" maxFontSizeMultiplier={maxFontSizeMultiplier}>
                            {label}
                        </Text>
                        <ProtectedText
                            className={cn('ml-auto text-right text-[17px] tabular-nums', amountClassName)}
                            placeholderText={placeholderText}
                            maxFontSizeMultiplier={maxFontSizeMultiplier}
                        >
                            {value}
                        </ProtectedText>
                    </View>
                    {isNotEmptyString(subtitle) ? (
                        <Text
                            className="text-secondary-foreground text-[13px] leading-[18px]"
                            numberOfLines={2}
                            maxFontSizeMultiplier={TITLE_MAX_FONT_SIZE_MULTIPLIER}
                            testID={subtitleTestID}
                        >
                            {subtitle}
                        </Text>
                    ) : null}
                </View>
            }
        />
    );
};
