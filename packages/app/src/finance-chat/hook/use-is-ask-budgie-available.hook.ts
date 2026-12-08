import { useAtomValue } from '@effect/atom-react/Hooks';

import { isAiEnabled } from '../../@generic/utils/is-ai-enabled.util';
import { appleIntelligenceAvailabilityAtom } from '../../ai/constant/apple-intelligence-availability-atom.constant';
import { useSetting } from '../../settings/hook/use-setting.hook';
import { isFinanceChatModelUsable } from '../utils/is-finance-chat-model-usable.util';

export const useIsAskBudgieAvailable = (): boolean => {
    const isChatEnabled = useSetting('isAiChatEnabled');
    const model = useSetting('aiLanguageModel');
    const availability = useAtomValue(appleIntelligenceAvailabilityAtom);

    return isAiEnabled() && isChatEnabled && isFinanceChatModelUsable(model, availability);
};
