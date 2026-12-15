import { UserIconNameEnum } from '@budgie/contracts';
import { useLingui } from '@lingui/react/macro';
import { View } from 'react-native';

import { HapticPressable } from '../../../@generic/component/haptic-pressable/haptic-pressable';
import { Icon } from '../../../@generic/component/icon/icon';
import { BUTTON_PRESSED_SCALE } from '../../../@generic/constant/motion.constant';
import { CreateTransactionMenuSelector } from '../create-transaction-menu/create-transaction-menu.selector';

interface Props {
    readonly onPress: () => void;
}

export const CreateMenuVoiceButton = ({ onPress }: Props) => {
    const { t } = useLingui();
    const label = t`Add by voice`;

    return (
        <HapticPressable
            pressedScale={BUTTON_PRESSED_SCALE}
            className="h-18 w-18"
            hitSlop={0}
            accessibilityRole="button"
            accessibilityLabel={label}
            accessibilityShowsLargeContentViewer
            accessibilityLargeContentTitle={label}
            collapsable={false}
            onPress={onPress}
            testID={CreateTransactionMenuSelector.AiButton}
        >
            <View className="h-full w-full items-center justify-center rounded-full bg-grouped-surface-row dark:bg-surface-disc">
                <Icon className="text-primary" icon={UserIconNameEnum.Mic} size={26} />
            </View>
        </HapticPressable>
    );
};
