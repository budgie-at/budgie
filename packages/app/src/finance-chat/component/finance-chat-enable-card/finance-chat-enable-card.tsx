import { AiLanguageModelEnum, Db, logAndContinue } from '@budgie/contracts';
import { useAtomValue } from '@effect/atom-react/Hooks';
import { useLingui } from '@lingui/react/macro';
import * as Effect from 'effect/Effect';
import { useState } from 'react';
import { Text, View } from 'react-native';

import { PillButton } from '../../../@generic/component/pill-button/pill-button';
import { useFormatGigabytes } from '../../../@generic/hook/use-format-gigabytes.hook';
import { appRuntime } from '../../../@generic/runtime/app.runtime';
import { toastOnFailure } from '../../../@generic/utils/toast-on-failure.util';
import { AI_MODEL_FILES } from '../../../ai/constant/ai-model-files.constant';
import { aiModelDownloadSnapshotAtom } from '../../../ai/constant/ai-snapshot-atoms.constant';
import { appleIntelligenceAvailabilityAtom } from '../../../ai/constant/apple-intelligence-availability-atom.constant';
import { recommendedAiLanguageModelAtom } from '../../../ai/constant/recommended-ai-language-model-atom.constant';
import { AiSubsystemNameEnum } from '../../../ai/enum/ai-subsystem-name.enum';
import { isAiLanguageModelUsable } from '../../../ai/utils/is-ai-language-model-usable.util';
import { useSetting } from '../../../settings/hook/use-setting.hook';
import { updateAiFeatureMutation, updateSettingsMutation } from '../../../settings/mutation/update-settings.mutation';
import { FINANCE_CHAT_MAX_FONT_SIZE_MULTIPLIER } from '../../constant/finance-chat-max-font-size-multiplier.constant';
import { FinanceChatSelector } from '../../selector/finance-chat.selector';

export const FinanceChatEnableCard = () => {
    const { t } = useLingui();
    const [isEnabling, setIsEnabling] = useState(false);
    const storedModel = useSetting('aiLanguageModel');
    const isVoiceInputEnabled = useSetting('isAiVoiceInputEnabled');
    const isTranslationsEnabled = useSetting('isAiTranslationsEnabled');
    const recommendedModel = useAtomValue(recommendedAiLanguageModelAtom);
    const isStoredModelUsable = useAtomValue(appleIntelligenceAvailabilityAtom, availability =>
        isAiLanguageModelUsable(storedModel, availability)
    );
    const isLiteDownloaded = useAtomValue(aiModelDownloadSnapshotAtom, snapshot => snapshot.models[AiSubsystemNameEnum.CHAT].isComplete);
    const model = (isVoiceInputEnabled || isTranslationsEnabled) && isStoredModelUsable ? storedModel : recommendedModel;
    const formatGigabytes = useFormatGigabytes();
    const size = formatGigabytes(AI_MODEL_FILES[AiSubsystemNameEnum.CHAT].estimatedBytes);
    const liteNote = isLiteDownloaded
        ? t`Uses Budgie Lite, already on this phone.`
        : t`One-time ${size} GB download for Budgie Lite. Best on Wi‑Fi.`;
    const modelNote =
        model === AiLanguageModelEnum.APPLE_FOUNDATION ? t`Uses Apple Intelligence on this iPhone. Nothing to download.` : liteNote;

    const handleEnable = () => {
        const modelWrite = storedModel === model ? Effect.void : updateSettingsMutation({ aiLanguageModel: model });

        setIsEnabling(true);
        appRuntime.runFork(
            logAndContinue(
                Db.transaction(modelWrite.pipe(Effect.andThen(updateAiFeatureMutation('isAiChatEnabled', true)))).pipe(
                    toastOnFailure(t`Could not update AI feature`),
                    Effect.ensuring(Effect.sync(() => void setIsEnabling(false)))
                )
            )
        );
    };

    return (
        <View className="gap-y-md px-5xl pt-[8px] pb-[12px]" testID={FinanceChatSelector.EnableCard}>
            <Text
                className="text-secondary-foreground text-center text-[13px]"
                maxFontSizeMultiplier={FINANCE_CHAT_MAX_FONT_SIZE_MULTIPLIER}
                testID={FinanceChatSelector.EnableModelNote}
            >
                {modelNote}
            </Text>
            <PillButton
                label={t`Turn on`}
                variant="primary"
                isLoading={isEnabling}
                onPress={handleEnable}
                testID={FinanceChatSelector.EnableButton}
            />
        </View>
    );
};
