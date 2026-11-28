import { UserIconNameEnum } from '@budgie/contracts';
import { useLingui } from '@lingui/react/macro';
import { router } from 'expo-router';
import { Text } from 'react-native';

import { HapticPressable } from '../../../@generic/component/haptic-pressable/haptic-pressable';
import { Icon } from '../../../@generic/component/icon/icon';
import { MAX_FONT_SIZE_MULTIPLIER } from '../../../@generic/constant/max-font-size-multiplier.constant';
import { useSetting } from '../../../settings/hook/use-setting.hook';
import { FINANCE_CHAT_MODEL_NAME } from '../../constant/finance-chat-text.constant';
import { FinanceChatSelector } from '../../selector/finance-chat.selector';

export const FinanceChatModelPill = () => {
    const { t } = useLingui();
    const model = useSetting('financeChatModel');
    const modelName = t(FINANCE_CHAT_MODEL_NAME[model]);

    const handlePress = () => {
        router.push('/finance-chat-model');
    };

    return (
        <HapticPressable
            accessibilityLabel={t`Chat model: ${modelName}`}
            accessibilityRole="button"
            className="min-h-[32px] min-w-0 shrink flex-row items-center gap-x-[4px] rounded-full bg-surface-disc px-[10px]"
            onPress={handlePress}
            testID={FinanceChatSelector.ModelPill}
        >
            <Text
                className="text-primary shrink text-[13px] font-medium"
                numberOfLines={1}
                maxFontSizeMultiplier={MAX_FONT_SIZE_MULTIPLIER}
            >
                {modelName}
            </Text>
            <Icon icon={UserIconNameEnum.ChevronDown} className="text-primary" size={14} />
        </HapticPressable>
    );
};
