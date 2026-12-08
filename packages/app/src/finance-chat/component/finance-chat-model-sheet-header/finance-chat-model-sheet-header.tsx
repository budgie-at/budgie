import { Trans, useLingui } from '@lingui/react/macro';
import { Text, View } from 'react-native';

import { MorphingSheetDragZone } from '../../../@generic/component/morphing-sheet-drag-zone/morphing-sheet-drag-zone';
import { SheetHeaderAction } from '../../../@generic/component/sheet-header-action/sheet-header-action';
import { MAX_FONT_SIZE_MULTIPLIER } from '../../../@generic/constant/max-font-size-multiplier.constant';
import { useMorphingSheetDismiss } from '../../../@generic/context/morphing-sheet.context';
import { FinanceChatSelector } from '../../selector/finance-chat.selector';

export const FinanceChatModelSheetHeader = () => {
    const { t } = useLingui();
    const dismiss = useMorphingSheetDismiss();

    return (
        <MorphingSheetDragZone>
            <View className="gap-y-[4px] pt-[6px] pb-[10px]">
                <View className="min-h-[44px] flex-row items-center justify-end px-lg">
                    <Text
                        className="text-primary absolute inset-x-[72px] text-center text-[17px] font-semibold leading-[22px]"
                        accessibilityRole="header"
                        numberOfLines={2}
                        maxFontSizeMultiplier={MAX_FONT_SIZE_MULTIPLIER}
                    >
                        <Trans>AI model</Trans>
                    </Text>
                    <View className="min-h-[44px] min-w-[44px] items-center justify-center">
                        <SheetHeaderAction label={t`Done`} onPress={dismiss} testID={FinanceChatSelector.ModelSheetDone} />
                    </View>
                </View>
                <Text
                    className="text-secondary-foreground px-3xl text-center text-[14px] leading-[19px]"
                    maxFontSizeMultiplier={MAX_FONT_SIZE_MULTIPLIER}
                >
                    <Trans>Used for Ask Budgie, voice notes and translations.</Trans>
                </Text>
            </View>
        </MorphingSheetDragZone>
    );
};
