import { FinanceChatModelEnum, logAndContinue } from '@budgie/contracts';
import { useAtomValue } from '@effect/atom-react/Hooks';
import { useLingui } from '@lingui/react/macro';

import { appRuntime } from '../../../@generic/runtime/app.runtime';
import { aiModelDownloadSnapshotAtom } from '../../../ai/constant/ai-snapshot-atoms.constant';
import { AiSubsystemNameEnum } from '../../../ai/enum/ai-subsystem-name.enum';
import { useSetting } from '../../../settings/hook/use-setting.hook';
import { updateSettingsMutation } from '../../../settings/mutation/update-settings.mutation';
import { FINANCE_CHAT_MODEL_NAME } from '../../constant/finance-chat-text.constant';
import { FinanceChatModelCardFrame } from '../finance-chat-model-card-frame/finance-chat-model-card-frame';
import { FinanceChatModelTradeOff } from '../finance-chat-model-trade-off/finance-chat-model-trade-off';

export const FinanceChatLiteModelCard = () => {
    const { t } = useLingui();
    const selectedModel = useSetting('financeChatModel');
    const { models } = useAtomValue(aiModelDownloadSnapshotAtom);
    const downloadNote = models[AiSubsystemNameEnum.CHAT].isComplete ? t`Already downloaded` : t`One-time download needed`;

    const handleSelect = () => {
        appRuntime.runFork(logAndContinue(updateSettingsMutation({ financeChatModel: FinanceChatModelEnum.QWEN_1_7B })));
    };

    return (
        <FinanceChatModelCardFrame
            model={FinanceChatModelEnum.QWEN_1_7B}
            title={t(FINANCE_CHAT_MODEL_NAME[FinanceChatModelEnum.QWEN_1_7B])}
            isSelected={selectedModel === FinanceChatModelEnum.QWEN_1_7B}
            isDisabled={false}
            disabledReason={null}
            onPress={handleSelect}
        >
            <FinanceChatModelTradeOff text={t`Works on every iPhone`} />
            <FinanceChatModelTradeOff text={t`Slower and simpler answers than Apple Intelligence`} />
            <FinanceChatModelTradeOff text={downloadNote} />
        </FinanceChatModelCardFrame>
    );
};
