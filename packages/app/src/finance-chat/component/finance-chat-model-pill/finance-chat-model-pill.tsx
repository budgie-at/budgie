import { UserIconNameEnum } from '@budgie/contracts';
import { FinanceChatPhaseEnum, financeChatPhaseAtom } from '@budgie/finance-chat';
import { useAtomValue } from '@effect/atom-react/Hooks';
import { useLingui } from '@lingui/react/macro';
import { router } from 'expo-router';
import { Text, View } from 'react-native';

import { HapticPressable } from '../../../@generic/component/haptic-pressable/haptic-pressable';
import { Icon } from '../../../@generic/component/icon/icon';
import { MAX_FONT_SIZE_MULTIPLIER } from '../../../@generic/constant/max-font-size-multiplier.constant';
import { cn } from '../../../@generic/utils/cn.util';
import { AI_LANGUAGE_MODEL_NAME } from '../../../ai/constant/ai-language-model-text.constant';
import { appleIntelligenceAvailabilityAtom } from '../../../ai/constant/apple-intelligence-availability-atom.constant';
import { isAiLanguageModelUsable } from '../../../ai/utils/is-ai-language-model-usable.util';
import { isAppleIntelligenceOffered } from '../../../ai/utils/is-apple-intelligence-offered.util';
import { useSetting } from '../../../settings/hook/use-setting.hook';
import { FinanceChatReadinessEnum } from '../../enum/finance-chat-readiness.enum';
import { useFinanceChatReadiness } from '../../hook/use-finance-chat-readiness.hook';
import { FinanceChatSelector } from '../../selector/finance-chat.selector';

export const FinanceChatModelPill = () => {
    const { t } = useLingui();
    const model = useSetting('aiLanguageModel');
    const isChatDisabled = useFinanceChatReadiness() === FinanceChatReadinessEnum.CHAT_DISABLED;
    const isAnswering = useAtomValue(financeChatPhaseAtom) === FinanceChatPhaseEnum.ANSWERING;
    const isSwitchable = useAtomValue(
        appleIntelligenceAvailabilityAtom,
        availability => isAppleIntelligenceOffered(availability) || !isAiLanguageModelUsable(model, availability)
    );
    const modelName = t(AI_LANGUAGE_MODEL_NAME[model]);
    const accessibilityState = { disabled: isAnswering };

    const handlePress = () => {
        router.push('/finance-chat-model');
    };

    if (isChatDisabled) {
        return null;
    }

    if (!isSwitchable) {
        return (
            <Text
                className="text-secondary-foreground mt-[2px] shrink text-[13px] font-medium"
                numberOfLines={1}
                maxFontSizeMultiplier={MAX_FONT_SIZE_MULTIPLIER}
            >
                {modelName}
            </Text>
        );
    }

    return (
        <View className="max-w-full pt-[2px] pb-[10px]">
            <HapticPressable
                accessibilityLabel={t`Chat model: ${modelName}`}
                accessibilityRole="button"
                accessibilityState={accessibilityState}
                className={cn(
                    'min-h-[32px] max-w-full flex-row items-center gap-x-[4px] rounded-full bg-surface-disc px-[10px]',
                    isAnswering && 'opacity-40'
                )}
                disabled={isAnswering}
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
        </View>
    );
};
