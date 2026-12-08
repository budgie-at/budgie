import { AiLanguageModelEnum, logAndContinue } from '@budgie/contracts';
import { useAtomValue } from '@effect/atom-react/Hooks';
import { useLingui } from '@lingui/react/macro';

import { isDefined } from '@rnw-community/shared';

import { appRuntime } from '../../../@generic/runtime/app.runtime';
import { AI_LANGUAGE_MODEL_NAME, AI_LANGUAGE_MODEL_UNAVAILABLE_REASON } from '../../../ai/constant/ai-language-model-text.constant';
import { appleIntelligenceAvailabilityAtom } from '../../../ai/constant/apple-intelligence-availability-atom.constant';
import { useSetting } from '../../../settings/hook/use-setting.hook';
import { updateSettingsMutation } from '../../../settings/mutation/update-settings.mutation';
import { isFinanceChatModelUsable } from '../../utils/is-finance-chat-model-usable.util';
import { FinanceChatModelCardFrame } from '../finance-chat-model-card-frame/finance-chat-model-card-frame';
import { FinanceChatModelTradeOff } from '../finance-chat-model-trade-off/finance-chat-model-trade-off';

export const FinanceChatAppleModelCard = () => {
    const { t } = useLingui();
    const selectedModel = useSetting('aiLanguageModel');
    const availability = useAtomValue(appleIntelligenceAvailabilityAtom);
    const isUsable = isFinanceChatModelUsable(AiLanguageModelEnum.APPLE_FOUNDATION, availability);
    const disabledReason =
        !isUsable && isDefined(availability.reason) ? t(AI_LANGUAGE_MODEL_UNAVAILABLE_REASON[availability.reason]) : null;
    const isOtherLanguageFallback = availability.isAvailable && !availability.isLanguageSupported;

    const handleSelect = () => {
        appRuntime.runFork(logAndContinue(updateSettingsMutation({ aiLanguageModel: AiLanguageModelEnum.APPLE_FOUNDATION })));
    };

    return (
        <FinanceChatModelCardFrame
            model={AiLanguageModelEnum.APPLE_FOUNDATION}
            title={t(AI_LANGUAGE_MODEL_NAME[AiLanguageModelEnum.APPLE_FOUNDATION])}
            isSelected={selectedModel === AiLanguageModelEnum.APPLE_FOUNDATION}
            isDisabled={!isUsable}
            disabledReason={disabledReason}
            onPress={handleSelect}
        >
            <FinanceChatModelTradeOff text={t`Fastest and the most fluent answers`} />
            {isOtherLanguageFallback ? (
                <FinanceChatModelTradeOff
                    text={t`Works in English and Apple-supported languages; other languages need Budgie Lite downloaded`}
                />
            ) : (
                <FinanceChatModelTradeOff text={t`Nothing extra to download for answers`} />
            )}
        </FinanceChatModelCardFrame>
    );
};
