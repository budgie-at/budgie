import { AiLanguageModelEnum, logAndContinue } from '@budgie/contracts';
import { useAtomValue } from '@effect/atom-react/Hooks';
import { useLingui } from '@lingui/react/macro';

import { useFormatGigabytes } from '../../../@generic/hook/use-format-gigabytes.hook';
import { appRuntime } from '../../../@generic/runtime/app.runtime';
import { AI_LANGUAGE_MODEL_NAME } from '../../../ai/constant/ai-language-model-text.constant';
import { AI_MODEL_FILES } from '../../../ai/constant/ai-model-files.constant';
import { aiModelDownloadSnapshotAtom } from '../../../ai/constant/ai-snapshot-atoms.constant';
import { appleIntelligenceAvailabilityAtom } from '../../../ai/constant/apple-intelligence-availability-atom.constant';
import { AiSubsystemNameEnum } from '../../../ai/enum/ai-subsystem-name.enum';
import { isAiLanguageModelUsable } from '../../../ai/utils/is-ai-language-model-usable.util';
import { useSetting } from '../../../settings/hook/use-setting.hook';
import { updateSettingsMutation } from '../../../settings/mutation/update-settings.mutation';
import { FinanceChatModelCardFrame } from '../finance-chat-model-card-frame/finance-chat-model-card-frame';
import { FinanceChatModelTradeOff } from '../finance-chat-model-trade-off/finance-chat-model-trade-off';

export const FinanceChatLiteModelCard = () => {
    const { t } = useLingui();
    const selectedModel = useSetting('aiLanguageModel');
    const { models } = useAtomValue(aiModelDownloadSnapshotAtom);
    const formatGigabytes = useFormatGigabytes();
    const isAppleUsable = useAtomValue(appleIntelligenceAvailabilityAtom, availability =>
        isAiLanguageModelUsable(AiLanguageModelEnum.APPLE_FOUNDATION, availability)
    );
    const isDownloaded = models[AiSubsystemNameEnum.CHAT].isComplete;
    const size = formatGigabytes(AI_MODEL_FILES[AiSubsystemNameEnum.CHAT].estimatedBytes);
    const downloadNote = isDownloaded ? t`Already downloaded` : t`One-time ${size} GB download`;

    const handleSelect = () => {
        appRuntime.runFork(logAndContinue(updateSettingsMutation({ aiLanguageModel: AiLanguageModelEnum.QWEN_1_7B })));
    };

    return (
        <FinanceChatModelCardFrame
            model={AiLanguageModelEnum.QWEN_1_7B}
            title={t(AI_LANGUAGE_MODEL_NAME[AiLanguageModelEnum.QWEN_1_7B])}
            isSelected={selectedModel === AiLanguageModelEnum.QWEN_1_7B}
            isDisabled={false}
            disabledReason={null}
            onPress={handleSelect}
        >
            <FinanceChatModelTradeOff text={t`Works on any phone`} />
            {isAppleUsable ? <FinanceChatModelTradeOff text={t`Slower and simpler answers than Apple Intelligence`} isDownside /> : null}
            <FinanceChatModelTradeOff text={downloadNote} isDownside={!isDownloaded} />
        </FinanceChatModelCardFrame>
    );
};
