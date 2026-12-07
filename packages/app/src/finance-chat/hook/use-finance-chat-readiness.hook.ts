import { useAtomValue } from '@effect/atom-react/Hooks';

import { aiModelDownloadSummaryAtom } from '../../ai/constant/ai-model-download-summary-atom.constant';
import { chatModelSnapshotAtom } from '../../ai/constant/ai-snapshot-atoms.constant';
import { appleIntelligenceAvailabilityAtom } from '../../ai/constant/apple-intelligence-availability-atom.constant';
import { useSetting } from '../../settings/hook/use-setting.hook';
import { getFinanceChatReadiness } from '../utils/get-finance-chat-readiness.util';

import type { FinanceChatReadinessEnum } from '../enum/finance-chat-readiness.enum';

export const useFinanceChatReadiness = (): FinanceChatReadinessEnum => {
    const isAiChatEnabled = useSetting('isAiChatEnabled');
    const model = useSetting('aiLanguageModel');
    const chatStatus = useAtomValue(chatModelSnapshotAtom, snapshot => snapshot.status);
    const downloadStatus = useAtomValue(aiModelDownloadSummaryAtom, summary => summary.status);
    const appleAvailability = useAtomValue(appleIntelligenceAvailabilityAtom);

    return getFinanceChatReadiness({ isAiChatEnabled, model, chatStatus, downloadStatus, appleAvailability });
};
