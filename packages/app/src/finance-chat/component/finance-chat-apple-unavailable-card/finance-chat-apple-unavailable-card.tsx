import { AiLanguageModelEnum, logAndContinue } from '@budgie/contracts';
import { useAtomValue } from '@effect/atom-react/Hooks';
import { Trans, useLingui } from '@lingui/react/macro';
import { Text, View } from 'react-native';

import { isDefined } from '@rnw-community/shared';

import { appRuntime } from '../../../@generic/runtime/app.runtime';
import {
    AI_LANGUAGE_MODEL_LANGUAGE_UNSUPPORTED_REASON,
    AI_LANGUAGE_MODEL_UNAVAILABLE_REASON
} from '../../../ai/constant/ai-language-model-text.constant';
import { appleIntelligenceAvailabilityAtom } from '../../../ai/constant/apple-intelligence-availability-atom.constant';
import { SettingsPillButton } from '../../../settings/components/settings-pill-button/settings-pill-button';
import { updateSettingsMutation } from '../../../settings/mutation/update-settings.mutation';
import { FINANCE_CHAT_MAX_FONT_SIZE_MULTIPLIER } from '../../constant/finance-chat-max-font-size-multiplier.constant';
import { FinanceChatSelector } from '../../selector/finance-chat.selector';

export const FinanceChatAppleUnavailableCard = () => {
    const { t } = useLingui();
    const { reason, isLanguageSupported } = useAtomValue(appleIntelligenceAvailabilityAtom);
    const unsupportedLanguageLabel = isLanguageSupported ? null : t(AI_LANGUAGE_MODEL_LANGUAGE_UNSUPPORTED_REASON);
    const reasonLabel = isDefined(reason) ? t(AI_LANGUAGE_MODEL_UNAVAILABLE_REASON[reason]) : unsupportedLanguageLabel;

    const handleSwitchToLite = () => {
        appRuntime.runFork(logAndContinue(updateSettingsMutation({ aiLanguageModel: AiLanguageModelEnum.QWEN_1_7B })));
    };

    return (
        <View className="gap-y-[12px] px-5xl py-[12px]" testID={FinanceChatSelector.AppleUnavailableCard}>
            <View className="gap-y-[4px]">
                <Text className="text-primary text-[15px]" maxFontSizeMultiplier={FINANCE_CHAT_MAX_FONT_SIZE_MULTIPLIER}>
                    <Trans>Apple Intelligence isn’t available right now. Budgie Lite works on any phone.</Trans>
                </Text>
                {isDefined(reasonLabel) ? (
                    <Text
                        className="text-secondary-foreground text-[14px] leading-[19px]"
                        maxFontSizeMultiplier={FINANCE_CHAT_MAX_FONT_SIZE_MULTIPLIER}
                    >
                        {reasonLabel}
                    </Text>
                ) : null}
            </View>
            <SettingsPillButton
                className="self-start"
                label={t`Switch to Budgie Lite`}
                variant="cta"
                onPress={handleSwitchToLite}
                testID={FinanceChatSelector.SwitchToLiteButton}
            />
        </View>
    );
};
