import { Text, View } from 'react-native';

import { HapticPressable } from '../../../@generic/component/haptic-pressable/haptic-pressable';
import { Icon } from '../../../@generic/component/icon/icon';
import { HapticPressFeedbackEnum } from '../../../@generic/enum/haptic-press-feedback.enum';
import { TestIDPartEnum } from '../../../@generic/enum/test-id-part.enum';
import { testID as testIDProps } from '../../../@generic/utils/test-id.util';
import { CREATE_MENU_MAX_FONT_SIZE_MULTIPLIER } from '../../constant/create-menu-max-font-size-multiplier.constant';
import { CREATE_MENU_MIN_FONT_SCALE } from '../../constant/create-menu-min-font-scale.constant';
import { createMenuButtonAccessibility } from '../../utils/create-menu-button-accessibility.util';

import type { CreateMenuItemPropsInterface } from '../../interface/create-menu-item-props.interface';
import type { Ref } from 'react';

interface Props extends CreateMenuItemPropsInterface {
    readonly ref?: Ref<View>;
}

const ICON_SIZE = 22;
const PRESSED_SCALE = 0.97;

export const CreateMenuPrimaryAction = ({ icon, label, testID, onPress, ref }: Props) => (
    <HapticPressable
        ref={ref}
        pressedScale={PRESSED_SCALE}
        pressFeedback={HapticPressFeedbackEnum.COMMIT}
        className="h-18 flex-1"
        collapsable={false}
        hitSlop={0}
        onPress={onPress}
        testID={testID}
        {...createMenuButtonAccessibility(label)}
    >
        <View className="h-full flex-row items-center justify-center gap-sm rounded-full bg-cta-background px-xl">
            <Icon className="text-cta-foreground" icon={icon} size={ICON_SIZE} />
            <Text
                className="shrink text-[17px] font-semibold text-cta-foreground"
                maxFontSizeMultiplier={CREATE_MENU_MAX_FONT_SIZE_MULTIPLIER}
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={CREATE_MENU_MIN_FONT_SCALE}
                {...testIDProps(testID, TestIDPartEnum.LABEL)}
            >
                {label}
            </Text>
        </View>
    </HapticPressable>
);
