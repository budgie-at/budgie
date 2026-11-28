import { useAtomValue } from '@effect/atom-react/Hooks';

import { aiModelDownloadSummaryAtom } from '../../ai/constant/ai-model-download-summary-atom.constant';
import { chatModelSnapshotAtom } from '../../ai/constant/ai-snapshot-atoms.constant';
import { useSetting } from '../../settings/hook/use-setting.hook';
import { financeChatAppleAvailabilityAtom } from '../constant/finance-chat-apple-availability-atom.constant';
import { getFinanceChatReadiness } from '../utils/get-finance-chat-readiness.util';

import type { FinanceChatReadinessEnum } from '../enum/finance-chat-readiness.enum';

export const useFinanceChatReadiness = (): FinanceChatReadinessEnum => {
    const isAiChatEnabled = useSetting('isAiChatEnabled');
    const model = useSetting('financeChatModel');
    const { status: chatStatus } = useAtomValue(chatModelSnapshotAtom);
    const { status: downloadStatus } = useAtomValue(aiModelDownloadSummaryAtom);
    const appleAvailability = useAtomValue(financeChatAppleAvailabilityAtom);

    return getFinanceChatReadiness({ isAiChatEnabled, model, chatStatus, downloadStatus, appleAvailability });
};
