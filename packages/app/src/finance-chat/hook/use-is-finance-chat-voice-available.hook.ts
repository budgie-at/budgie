import { useAtomValue } from '@effect/atom-react/Hooks';

import { aiModelDownloadSummaryAtom } from '../../ai/constant/ai-model-download-summary-atom.constant';
import { sttSnapshotAtom } from '../../ai/constant/ai-snapshot-atoms.constant';
import { AiModelDownloadStatusEnum } from '../../ai/enum/ai-model-download-status.enum';
import { AiSubsystemStatusEnum } from '../../ai/enum/ai-subsystem-status.enum';
import { useSetting } from '../../settings/hook/use-setting.hook';

export const useIsFinanceChatVoiceAvailable = (): boolean => {
    const isVoiceInputEnabled = useSetting('isAiVoiceInputEnabled');
    const { status: downloadStatus } = useAtomValue(aiModelDownloadSummaryAtom);
    const { status: sttStatus } = useAtomValue(sttSnapshotAtom);

    return isVoiceInputEnabled && downloadStatus === AiModelDownloadStatusEnum.READY && sttStatus !== AiSubsystemStatusEnum.ERROR;
};
