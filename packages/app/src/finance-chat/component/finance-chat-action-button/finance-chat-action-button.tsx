import { Text } from 'react-native';

import { HapticPressable } from '../../../@generic/component/haptic-pressable/haptic-pressable';
import { Icon } from '../../../@generic/component/icon/icon';
import { FINANCE_CHAT_MAX_FONT_SIZE_MULTIPLIER } from '../../constant/finance-chat-max-font-size-multiplier.constant';

import type { UserIconNameEnum } from '@budgie/contracts';

interface Props {
    readonly icon: UserIconNameEnum;
    readonly label: string;
    readonly onPress: () => void;
    readonly testID: string;
}

export const FinanceChatActionButton = ({ icon, label, onPress, testID }: Props) => (
    <HapticPressable
        accessibilityLabel={label}
        accessibilityRole="button"
        className="min-h-[44px] flex-row items-center gap-x-[6px] rounded-full border border-surface-separator px-[14px] dark:border-secondary-foreground/40"
        onPress={onPress}
        testID={testID}
    >
        <Icon icon={icon} className="text-primary" size={16} />
        <Text className="text-primary text-[15px] font-medium" maxFontSizeMultiplier={FINANCE_CHAT_MAX_FONT_SIZE_MULTIPLIER}>
            {label}
        </Text>
    </HapticPressable>
);
