import { UserIconNameEnum } from '@budgie/contracts';
import { FinanceChatPhaseEnum, financeChatPhaseAtom } from '@budgie/finance-chat';
import { useAtomValue } from '@effect/atom-react/Hooks';
import { Trans, useLingui } from '@lingui/react/macro';
import { router } from 'expo-router';
import { Text } from 'react-native';

import { HapticPressable } from '../../../@generic/component/haptic-pressable/haptic-pressable';
import { Icon } from '../../../@generic/component/icon/icon';
import { MAX_FONT_SIZE_MULTIPLIER } from '../../../@generic/constant/max-font-size-multiplier.constant';
import { cn } from '../../../@generic/utils/cn.util';
import { AI_LANGUAGE_MODEL_NAME } from '../../../ai/constant/ai-language-model-text.constant';
import { appleIntelligenceAvailabilityAtom } from '../../../ai/constant/apple-intelligence-availability-atom.constant';
import { isAppleIntelligenceOffered } from '../../../ai/utils/is-apple-intelligence-offered.util';
import { useSetting } from '../../../settings/hook/use-setting.hook';
import { FinanceChatReadinessEnum } from '../../enum/finance-chat-readiness.enum';
import { useFinanceChatReadiness } from '../../hook/use-finance-chat-readiness.hook';
import { FinanceChatSelector } from '../../selector/finance-chat.selector';
import { isFinanceChatModelUsable } from '../../utils/is-finance-chat-model-usable.util';

const PRESSABLE_CLASSNAME = 'min-h-[44px] max-w-full flex-row items-center justify-center gap-x-[4px] px-md';

export const FinanceChatHeaderTitle = () => {
    const { t } = useLingui();
    const model = useSetting('aiLanguageModel');
    const isChatDisabled = useFinanceChatReadiness() === FinanceChatReadinessEnum.CHAT_DISABLED;
    const isAnswering = useAtomValue(financeChatPhaseAtom) === FinanceChatPhaseEnum.ANSWERING;
    const isSwitchable = useAtomValue(
        appleIntelligenceAvailabilityAtom,
        availability => isAppleIntelligenceOffered(availability) || !isFinanceChatModelUsable(model, availability)
    );
    const modelName = t(AI_LANGUAGE_MODEL_NAME[model]);
    const accessibilityState = { disabled: isAnswering };
    const pressableClassName = cn(PRESSABLE_CLASSNAME, isAnswering && 'opacity-40');

    const handlePress = () => {
        router.push('/finance-chat-model');
    };

    if (isChatDisabled || !isSwitchable) {
        return (
            <Text
                className="text-primary text-[17px] leading-[22px] font-semibold"
                accessibilityRole="header"
                numberOfLines={1}
                maxFontSizeMultiplier={MAX_FONT_SIZE_MULTIPLIER}
                testID={FinanceChatSelector.Header}
            >
                <Trans>Ask Budgie</Trans>
            </Text>
        );
    }

    return (
        <HapticPressable
            accessibilityLabel={t`Ask Budgie, ${modelName}`}
            accessibilityRole="button"
            accessibilityState={accessibilityState}
            className={pressableClassName}
            disabled={isAnswering}
            onPress={handlePress}
            testID={FinanceChatSelector.ModelPill}
        >
            <Text
                className="text-primary shrink text-[17px] leading-[22px] font-semibold"
                numberOfLines={1}
                maxFontSizeMultiplier={MAX_FONT_SIZE_MULTIPLIER}
                testID={FinanceChatSelector.Header}
            >
                <Trans>Ask Budgie</Trans>
            </Text>
            <Icon icon={UserIconNameEnum.ChevronDown} className="text-secondary-foreground" size={16} />
        </HapticPressable>
    );
};
