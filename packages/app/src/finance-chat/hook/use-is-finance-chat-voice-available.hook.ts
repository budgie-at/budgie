import { useAtomValue } from '@effect/atom-react/Hooks';

import { aiModelDownloadSnapshotAtom, sttSnapshotAtom } from '../../ai/constant/ai-snapshot-atoms.constant';
import { AiSubsystemNameEnum } from '../../ai/enum/ai-subsystem-name.enum';
import { AiSubsystemStatusEnum } from '../../ai/enum/ai-subsystem-status.enum';
import { useSetting } from '../../settings/hook/use-setting.hook';

export const useIsFinanceChatVoiceAvailable = (): boolean => {
    const isVoiceInputEnabled = useSetting('isAiVoiceInputEnabled');
    const isSttDownloaded = useAtomValue(aiModelDownloadSnapshotAtom, snapshot => snapshot.models[AiSubsystemNameEnum.STT].isComplete);
    const sttStatus = useAtomValue(sttSnapshotAtom, snapshot => snapshot.status);

    return isVoiceInputEnabled && isSttDownloaded && sttStatus !== AiSubsystemStatusEnum.ERROR;
};
