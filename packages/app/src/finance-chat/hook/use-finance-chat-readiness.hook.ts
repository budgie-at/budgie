import { AiLanguageModelEnum } from '@budgie/contracts';
import { useAtomValue } from '@effect/atom-react/Hooks';

import { appStateAtom } from '../../@generic/constant/app-state-atom.constant';
import { delayedFlagAtom } from '../../@generic/constant/delayed-flag-atom.constant';
import { aiModelDownloadSummaryAtom } from '../../ai/constant/ai-model-download-summary-atom.constant';
import { aiModelDownloadSnapshotAtom, chatModelSnapshotAtom } from '../../ai/constant/ai-snapshot-atoms.constant';
import { appleIntelligenceAvailabilityAtom } from '../../ai/constant/apple-intelligence-availability-atom.constant';
import { AiSubsystemNameEnum } from '../../ai/enum/ai-subsystem-name.enum';
import { AiSubsystemStatusEnum } from '../../ai/enum/ai-subsystem-status.enum';
import { useSetting } from '../../settings/hook/use-setting.hook';
import { getFinanceChatReadiness } from '../utils/get-finance-chat-readiness.util';

import type { FinanceChatReadinessEnum } from '../enum/finance-chat-readiness.enum';

const CHAT_MODEL_START_GRACE_MS = 20_000;
const STARTED_CHAT_STATUSES: ReadonlySet<AiSubsystemStatusEnum> = new Set([
    AiSubsystemStatusEnum.INITIALIZING,
    AiSubsystemStatusEnum.READY,
    AiSubsystemStatusEnum.ERROR
]);

export const useFinanceChatReadiness = (): FinanceChatReadinessEnum => {
    const isAiChatEnabled = useSetting('isAiChatEnabled');
    const model = useSetting('aiLanguageModel');
    const chatStatus = useAtomValue(chatModelSnapshotAtom, snapshot => snapshot.status);
    const downloadStatus = useAtomValue(aiModelDownloadSummaryAtom, summary => summary.status);
    const isChatModelDownloaded = useAtomValue(
        aiModelDownloadSnapshotAtom,
        snapshot => snapshot.models[AiSubsystemNameEnum.CHAT].isComplete
    );
    const appleAvailability = useAtomValue(appleIntelligenceAvailabilityAtom);

    const isAppActive = useAtomValue(appStateAtom) === 'active';
    const isChatModelWanted = isAiChatEnabled && model === AiLanguageModelEnum.QWEN_1_7B;
    const isWaitingForStart =
        isChatModelWanted && isAppActive && isChatModelDownloaded && !STARTED_CHAT_STATUSES.has(chatStatus);
    const isChatModelStartOverdue = useAtomValue(delayedFlagAtom([isWaitingForStart, CHAT_MODEL_START_GRACE_MS]));

    return getFinanceChatReadiness({
        isAiChatEnabled,
        model,
        chatStatus,
        downloadStatus,
        isChatModelDownloaded,
        isChatModelStartOverdue,
        appleAvailability
    });
};
