import { UserIconNameEnum } from '@budgie/contracts';
import { View } from 'react-native';

import { HapticPressable } from '../../../@generic/component/haptic-pressable/haptic-pressable';
import { Icon } from '../../../@generic/component/icon/icon';
import { BUTTON_PRESSED_SCALE } from '../../../@generic/constant/motion.constant';
import { CreateTransactionMenuSelector } from '../../../transaction/components/create-transaction-menu/create-transaction-menu.selector';

interface Props {
    readonly label: string;
    readonly onPress: () => void;
}

const HIT_SLOP = 8;

export const AskBudgieVoiceButton = ({ label, onPress }: Props) => (
    <HapticPressable
        pressedScale={BUTTON_PRESSED_SCALE}
        hitSlop={HIT_SLOP}
        accessibilityRole="button"
        accessibilityLabel={label}
        collapsable={false}
        onPress={onPress}
        testID={CreateTransactionMenuSelector.ChatVoiceButton}
    >
        <View className="size-[32px] items-center justify-center rounded-full border border-secondary-corner">
            <Icon className="text-primary" icon={UserIconNameEnum.AudioLines} size={18} />
        </View>
    </HapticPressable>
);
