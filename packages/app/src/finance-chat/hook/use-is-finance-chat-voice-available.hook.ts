import { useAtomValue } from '@effect/atom-react/Hooks';

import { aiModelDownloadSummaryAtom } from '../../ai/constant/ai-model-download-summary-atom.constant';
import { sttSnapshotAtom } from '../../ai/constant/ai-snapshot-atoms.constant';
import { AiModelDownloadStatusEnum } from '../../ai/enum/ai-model-download-status.enum';
import { AiSubsystemStatusEnum } from '../../ai/enum/ai-subsystem-status.enum';
import { useSetting } from '../../settings/hook/use-setting.hook';

export const useIsFinanceChatVoiceAvailable = (): boolean => {
    const isVoiceInputEnabled = useSetting('isAiVoiceInputEnabled');
    const downloadStatus = useAtomValue(aiModelDownloadSummaryAtom, summary => summary.status);
    const sttStatus = useAtomValue(sttSnapshotAtom, snapshot => snapshot.status);

    return isVoiceInputEnabled && downloadStatus === AiModelDownloadStatusEnum.READY && sttStatus !== AiSubsystemStatusEnum.ERROR;
};
