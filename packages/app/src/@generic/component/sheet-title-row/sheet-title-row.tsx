import { UserIconNameEnum } from '@budgie/contracts';
import { useLingui } from '@lingui/react/macro';
import { Text, View } from 'react-native';

import { useMorphingSheetDismiss } from '../../context/morphing-sheet.context';
import { HapticPressable } from '../haptic-pressable/haptic-pressable';
import { Icon } from '../icon/icon';
import { MorphingSheetDragZone } from '../morphing-sheet-drag-zone/morphing-sheet-drag-zone';

import type { ReactNode } from 'react';

interface Props {
    readonly title: string;
    readonly closeIcon?: UserIconNameEnum;
    readonly trailing?: ReactNode;
    readonly onClose?: () => void;
    readonly closeLabel?: string;
    readonly disabled?: boolean;
    readonly closeTestID?: string;
}

const MAX_HEADER_FONT_SCALE = 2;

export const SheetTitleRow = ({ title, trailing, onClose, closeLabel, disabled, closeTestID, closeIcon = UserIconNameEnum.X }: Props) => {
    const { t } = useLingui();
    const dismiss = useMorphingSheetDismiss();
    const handleClose = onClose ?? dismiss;

    return (
        <MorphingSheetDragZone>
            <View className="min-h-[56px] flex-row items-center gap-x-[12px] py-[6px]">
                <HapticPressable
                    onPress={handleClose}
                    disabled={disabled}
                    accessibilityRole="button"
                    accessibilityLabel={closeLabel ?? t`Close`}
                    testID={closeTestID}
                    className="h-[44px] w-[44px] shrink-0 items-center justify-center rounded-full bg-surface-fill active:opacity-70"
                >
                    <Icon icon={closeIcon} size={20} className="text-primary" />
                </HapticPressable>
                <View pointerEvents="none" className="min-w-0 flex-1 items-center justify-center">
                    <Text
                        className="text-primary text-center text-[17px] font-semibold leading-[22px]"
                        accessibilityRole="header"
                        numberOfLines={2}
                        maxFontSizeMultiplier={MAX_HEADER_FONT_SCALE}
                    >
                        {title}
                    </Text>
                </View>
                <View className="min-h-[44px] min-w-[44px] shrink-0 items-center justify-center">{trailing}</View>
            </View>
        </MorphingSheetDragZone>
    );
};
