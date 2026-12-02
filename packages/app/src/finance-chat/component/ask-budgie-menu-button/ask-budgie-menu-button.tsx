import { UserIconNameEnum } from '@budgie/contracts';
import { Trans, useLingui } from '@lingui/react/macro';
import { router } from 'expo-router';
import { Text, View } from 'react-native';

import { isDefined } from '@rnw-community/shared';

import { HapticPressable } from '../../../@generic/component/haptic-pressable/haptic-pressable';
import { Icon } from '../../../@generic/component/icon/icon';
import { BUTTON_PRESSED_SCALE } from '../../../@generic/constant/motion.constant';
import { useCreateActionContext } from '../../../@generic/context/create-action.context';
import { isAiEnabled } from '../../../@generic/utils/is-ai-enabled.util';
import { CreateTransactionMenuSelector } from '../../../transaction/components/create-transaction-menu/create-transaction-menu.selector';

interface Props {
    readonly onClose: () => void;
}

const LABEL_MAX_FONT_SIZE_MULTIPLIER = 1.3;

export const AskBudgieMenuButton = ({ onClose }: Props) => {
    const { t } = useLingui();
    const { createAction } = useCreateActionContext();
    const isVisible = isAiEnabled() && !isDefined(createAction);

    const handlePress = () => {
        onClose();
        router.push('/finance-chat');
    };

    if (!isVisible) {
        return null;
    }

    return (
        <HapticPressable
            pressedScale={BUTTON_PRESSED_SCALE}
            className="h-18 shrink"
            accessibilityRole="button"
            accessibilityLabel={t`Ask Budgie`}
            collapsable={false}
            onPress={handlePress}
            testID={CreateTransactionMenuSelector.ChatButton}
        >
            <View className="h-full flex-row items-center gap-x-[10px] rounded-full bg-primary pl-[20px] pr-[24px]">
                <Icon className="text-primary-reverse" icon={UserIconNameEnum.MessageCircle} size={26} />
                <Text
                    className="text-primary-reverse shrink text-[17px] font-semibold"
                    numberOfLines={1}
                    maxFontSizeMultiplier={LABEL_MAX_FONT_SIZE_MULTIPLIER}
                >
                    <Trans>Ask Budgie</Trans>
                </Text>
            </View>
        </HapticPressable>
    );
};
