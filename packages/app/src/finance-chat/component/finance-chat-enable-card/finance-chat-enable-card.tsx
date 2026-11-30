import { AiLanguageModelEnum, logAndContinue } from '@budgie/contracts';
import { useAtomValue } from '@effect/atom-react/Hooks';
import { Trans, useLingui } from '@lingui/react/macro';
import { Text, View } from 'react-native';

import { MAX_FONT_SIZE_MULTIPLIER } from '../../../@generic/constant/max-font-size-multiplier.constant';
import { appRuntime } from '../../../@generic/runtime/app.runtime';
import { toastOnFailure } from '../../../@generic/utils/toast-on-failure.util';
import { aiModelDownloadSnapshotAtom } from '../../../ai/constant/ai-snapshot-atoms.constant';
import { AiSubsystemNameEnum } from '../../../ai/enum/ai-subsystem-name.enum';
import { useAiModelDownloadAmounts } from '../../../ai/hook/use-ai-model-download-amounts.hook';
import { SettingsPillButton } from '../../../settings/components/settings-pill-button/settings-pill-button';
import { useSetting } from '../../../settings/hook/use-setting.hook';
import { enableAiChatMutation } from '../../../settings/mutation/update-settings.mutation';
import { financeChatRecommendedModelAtom } from '../../constant/finance-chat-recommended-model-atom.constant';
import { FinanceChatSelector } from '../../selector/finance-chat.selector';

export const FinanceChatEnableCard = () => {
    const { t } = useLingui();
    const recommendedModel = useAtomValue(financeChatRecommendedModelAtom);
    const aiLanguageModel = useSetting('aiLanguageModel');
    const isAiVoiceInputEnabled = useSetting('isAiVoiceInputEnabled');
    const isAiTranslationsEnabled = useSetting('isAiTranslationsEnabled');
    const { models } = useAtomValue(aiModelDownloadSnapshotAtom);
    const { remaining } = useAiModelDownloadAmounts();
    const isLiteDownloaded = models[AiSubsystemNameEnum.CHAT].isComplete;
    const liteNote = isLiteDownloaded
        ? t`Uses Budgie Lite, already on this iPhone.`
        : t`Uses Budgie Lite: a one-time ${remaining} GB download, best on Wi-Fi.`;
    const chatModel = isAiVoiceInputEnabled || isAiTranslationsEnabled ? aiLanguageModel : recommendedModel;
    const modelNote =
        chatModel === AiLanguageModelEnum.APPLE_FOUNDATION ? t`Uses Apple Intelligence on this iPhone. Nothing to download.` : liteNote;

    const handleEnable = () => {
        appRuntime.runFork(logAndContinue(enableAiChatMutation(chatModel).pipe(toastOnFailure(t`Could not update AI feature`))));
    };

    return (
        <View className="gap-y-[12px] px-5xl py-[12px]" testID={FinanceChatSelector.EnableCard}>
            <Text className="text-primary text-[15px]" maxFontSizeMultiplier={MAX_FONT_SIZE_MULTIPLIER}>
                <Trans>Turn on Ask Budgie to chat about your spending, budgets and balances.</Trans>
            </Text>
            <Text
                className="text-secondary-foreground text-[13px]"
                maxFontSizeMultiplier={MAX_FONT_SIZE_MULTIPLIER}
                testID={FinanceChatSelector.EnableModelNote}
            >
                {modelNote}
            </Text>
            <SettingsPillButton label={t`Turn on`} variant="cta" onPress={handleEnable} testID={FinanceChatSelector.EnableButton} />
        </View>
    );
};
