import { AiLanguageModelEnum } from '@budgie/contracts';
import { useAtomValue } from '@effect/atom-react/Hooks';
import { useLingui } from '@lingui/react/macro';
import { Text, View } from 'react-native';

import { AI_LANGUAGE_MODEL_NAME } from '../../../ai/constant/ai-language-model-text.constant';
import { appleIntelligenceAvailabilityAtom } from '../../../ai/constant/apple-intelligence-availability-atom.constant';
import { isAiLanguageModelUsable } from '../../../ai/utils/is-ai-language-model-usable.util';
import { useSetting } from '../../../settings/hook/use-setting.hook';
import { FINANCE_CHAT_MAX_FONT_SIZE_MULTIPLIER } from '../../constant/finance-chat-max-font-size-multiplier.constant';
import { FinanceChatSelector } from '../../selector/finance-chat.selector';
import { FinanceChatSwitchModelButton } from '../finance-chat-switch-model-button/finance-chat-switch-model-button';

export const FinanceChatModelErrorCard = () => {
    const { t } = useLingui();
    const model = useSetting('aiLanguageModel');
    const otherModel =
        model === AiLanguageModelEnum.APPLE_FOUNDATION ? AiLanguageModelEnum.QWEN_1_7B : AiLanguageModelEnum.APPLE_FOUNDATION;
    const otherModelName = t(AI_LANGUAGE_MODEL_NAME[otherModel]);
    const availability = useAtomValue(appleIntelligenceAvailabilityAtom);
    const message = isAiLanguageModelUsable(otherModel, availability)
        ? t`The chat model couldn’t start. Close and reopen the app, or switch models.`
        : t`The chat model couldn’t start. Close and reopen the app.`;

    return (
        <View className="items-start gap-y-[12px] px-5xl py-[12px]" testID={FinanceChatSelector.ModelErrorCard}>
            <Text className="text-primary text-[15px]" maxFontSizeMultiplier={FINANCE_CHAT_MAX_FONT_SIZE_MULTIPLIER}>
                {message}
            </Text>
            <FinanceChatSwitchModelButton
                model={otherModel}
                label={t`Switch to ${otherModelName}`}
                testID={FinanceChatSelector.SwitchModelButton}
            />
        </View>
    );
};
