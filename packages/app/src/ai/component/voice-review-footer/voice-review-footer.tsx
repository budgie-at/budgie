import { UserIconNameEnum } from '@budgie/contracts';
import { useLingui } from '@lingui/react/macro';
import { ReactNode } from 'react';
import { Text, View, useWindowDimensions } from 'react-native';

import { isPositiveNumber } from '@rnw-community/shared';

import { Button } from '../../../@generic/component/button/button';
import { EntityFormSubmitButton } from '../../../@generic/component/entity-form-submit-button/entity-form-submit-button';
import { MAX_CHROME_FONT_SIZE_MULTIPLIER } from '../../../@generic/constant/max-chrome-font-size-multiplier.constant';
import { useDisplayFormatDigits } from '../../../i18n/hook/use-display-format-digits.hook';

import { VoiceReviewFooterSelector } from './voice-review-footer.selector';

const VOICE_REVIEW_ACCESSIBILITY_FONT_SCALE = 1.35;
const TABULAR_NUMS_STYLE = { fontVariant: ['tabular-nums' as const] };

interface Props {
    readonly count: number;
    readonly isSaving: boolean;
    readonly totalAmount: number;
    readonly currencySymbol: string;
    readonly onReRecord: () => void;
    readonly children: ReactNode;
}

export const VoiceReviewFooter = (props: Props) => {
    const { count, isSaving, totalAmount, currencySymbol, onReRecord, children } = props;
    const { t } = useLingui();
    const { fontScale } = useWindowDimensions();
    const formatDigits = useDisplayFormatDigits();
    const reRecordIconProps = fontScale < VOICE_REVIEW_ACCESSIBILITY_FONT_SCALE ? { leftIcon: UserIconNameEnum.RefreshCw } : {};
    const totalLabel = formatDigits(totalAmount, `${currencySymbol} `);

    if (!isPositiveNumber(count)) {
        return (
            <EntityFormSubmitButton
                label={t`Re-record`}
                isReady
                isDisabled={isSaving}
                onPress={onReRecord}
                testID={VoiceReviewFooterSelector.ReRecordButton}
            />
        );
    }

    return (
        <>
            <View className="flex-row items-baseline justify-between gap-x-lg">
                <Text className="text-md text-secondary-foreground" maxFontSizeMultiplier={MAX_CHROME_FONT_SIZE_MULTIPLIER}>
                    {t`Total`}
                </Text>
                <Text
                    className="shrink text-2xl font-semibold text-primary"
                    style={TABULAR_NUMS_STYLE}
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    maxFontSizeMultiplier={MAX_CHROME_FONT_SIZE_MULTIPLIER}
                >
                    {totalLabel}
                </Text>
            </View>

            <Button
                size="lg"
                variant="secondary"
                {...reRecordIconProps}
                accessibilityLabel={t`Re-record`}
                content={<Text maxFontSizeMultiplier={MAX_CHROME_FONT_SIZE_MULTIPLIER}>{t`Re-record`}</Text>}
                onPress={onReRecord}
                disabled={isSaving}
                className="rounded-full px-md"
                testID={VoiceReviewFooterSelector.ReRecordButton}
            />

            {children}
        </>
    );
};
