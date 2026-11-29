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
            <View className="min-h-[56px] flex-row items-center gap-x-[12px] px-lg py-[6px]">
                <View className="min-w-[44px]" />
                <View pointerEvents="none" className="min-w-0 flex-1 items-center gap-y-[2px]">
                    <Text
                        className="text-primary text-center text-[17px] font-semibold leading-[22px]"
                        accessibilityRole="header"
                        numberOfLines={2}
                        maxFontSizeMultiplier={MAX_FONT_SIZE_MULTIPLIER}
                    >
                        <Trans>Chat model</Trans>
                    </Text>
                    <Text className="text-secondary-foreground text-center text-sm" maxFontSizeMultiplier={MAX_FONT_SIZE_MULTIPLIER}>
                        <Trans>Both run privately on your phone.</Trans>
                    </Text>
                </View>
                <View className="min-h-[44px] min-w-[44px] items-center justify-center">
                    <SheetHeaderAction label={t`Done`} onPress={dismiss} testID={FinanceChatSelector.ModelSheetDone} />
                </View>
            </View>
        </MorphingSheetDragZone>
    );
};
