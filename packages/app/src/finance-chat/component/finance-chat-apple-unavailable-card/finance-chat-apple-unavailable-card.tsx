import { AiLanguageModelEnum, logAndContinue } from '@budgie/contracts';
import { useAtomValue } from '@effect/atom-react/Hooks';
import { Trans, useLingui } from '@lingui/react/macro';
import { Text, View } from 'react-native';

import { isDefined } from '@rnw-community/shared';

import { MAX_FONT_SIZE_MULTIPLIER } from '../../../@generic/constant/max-font-size-multiplier.constant';
import { appRuntime } from '../../../@generic/runtime/app.runtime';
import { SettingsPillButton } from '../../../settings/components/settings-pill-button/settings-pill-button';
import { updateSettingsMutation } from '../../../settings/mutation/update-settings.mutation';
import { financeChatAppleAvailabilityAtom } from '../../constant/finance-chat-apple-availability-atom.constant';
import { FINANCE_CHAT_UNAVAILABLE_REASON } from '../../constant/finance-chat-text.constant';
import { FinanceChatSelector } from '../../selector/finance-chat.selector';

export const FinanceChatAppleUnavailableCard = () => {
    const { t } = useLingui();
    const { reason, isLanguageSupported } = useAtomValue(financeChatAppleAvailabilityAtom);
    const unsupportedLanguageLabel = isLanguageSupported ? null : t`Doesn’t support the current language`;
    const reasonLabel = isDefined(reason) ? t(FINANCE_CHAT_UNAVAILABLE_REASON[reason]) : unsupportedLanguageLabel;

    const handleSwitchToLite = () => {
        appRuntime.runFork(logAndContinue(updateSettingsMutation({ aiLanguageModel: AiLanguageModelEnum.QWEN_1_7B })));
    };

    return (
        <View className="gap-y-[12px] px-5xl py-[12px]" testID={FinanceChatSelector.AppleUnavailableCard}>
            <Text className="text-primary text-[15px]" maxFontSizeMultiplier={MAX_FONT_SIZE_MULTIPLIER}>
                <Trans>Apple Intelligence isn’t available right now. Budgie Lite works on every iPhone.</Trans>
            </Text>
            {isDefined(reasonLabel) ? (
                <Text className="text-secondary-foreground text-[13px]" maxFontSizeMultiplier={MAX_FONT_SIZE_MULTIPLIER}>
                    {reasonLabel}
                </Text>
            ) : null}
            <SettingsPillButton
                label={t`Switch to Budgie Lite`}
                variant="cta"
                onPress={handleSwitchToLite}
                testID={FinanceChatSelector.SwitchToLiteButton}
            />
        </View>
    );
};
