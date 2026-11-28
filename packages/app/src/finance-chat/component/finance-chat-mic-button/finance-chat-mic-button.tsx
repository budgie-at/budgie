import { UserIconNameEnum } from '@budgie/contracts';
import { useAtomValue } from '@effect/atom-react/Hooks';
import { useLingui } from '@lingui/react/macro';
import { useState } from 'react';

import { isNotEmptyString } from '@rnw-community/shared';

import { aiModelDownloadSummaryAtom } from '../../../ai/constant/ai-model-download-summary-atom.constant';
import { sttSnapshotAtom } from '../../../ai/constant/ai-snapshot-atoms.constant';
import { AiModelDownloadStatusEnum } from '../../../ai/enum/ai-model-download-status.enum';
import { AiSubsystemStatusEnum } from '../../../ai/enum/ai-subsystem-status.enum';
import { useSetting } from '../../../settings/hook/use-setting.hook';
import { financeChatPhaseAtom } from '../../constant/finance-chat-atoms.constant';
import { FinanceChatPhaseEnum } from '../../enum/finance-chat-phase.enum';
import { FinanceChatSelector } from '../../selector/finance-chat.selector';
import { runFinanceChatConversation } from '../../utils/run-finance-chat-conversation.util';
import { FinanceChatCircleButton } from '../finance-chat-circle-button/finance-chat-circle-button';
import { FinanceChatDictation } from '../finance-chat-dictation/finance-chat-dictation';

export const FinanceChatMicButton = () => {
    const { t } = useLingui();
    const [isListening, setIsListening] = useState(false);
    const isVoiceInputEnabled = useSetting('isAiVoiceInputEnabled');
    const { status: downloadStatus } = useAtomValue(aiModelDownloadSummaryAtom);
    const { status: sttStatus } = useAtomValue(sttSnapshotAtom);
    const isAnswering = useAtomValue(financeChatPhaseAtom) === FinanceChatPhaseEnum.ANSWERING;
    const isAvailable =
        isVoiceInputEnabled && downloadStatus === AiModelDownloadStatusEnum.READY && sttStatus !== AiSubsystemStatusEnum.ERROR;

    const handleStart = () => {
        setIsListening(true);
    };

    const handleFinish = (transcript: string) => {
        const question = transcript.trim();

        setIsListening(false);

        if (isNotEmptyString(question)) {
            runFinanceChatConversation(service => service.ask(question));
        }
    };

    if (!isAvailable && !isListening) {
        return null;
    }

    return isListening ? (
        <FinanceChatDictation onFinish={handleFinish} />
    ) : (
        <FinanceChatCircleButton
            icon={UserIconNameEnum.Mic}
            label={t`Dictate`}
            onPress={handleStart}
            isDisabled={isAnswering}
            testID={FinanceChatSelector.Composer.Mic}
        />
    );
};
