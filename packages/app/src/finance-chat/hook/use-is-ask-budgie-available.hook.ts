import { useAtomValue } from '@effect/atom-react/Hooks';

import { isAiEnabled } from '../../@generic/utils/is-ai-enabled.util';
import { appleIntelligenceAvailabilityAtom } from '../../ai/constant/apple-intelligence-availability-atom.constant';
import { isAiLanguageModelUsable } from '../../ai/utils/is-ai-language-model-usable.util';
import { useSetting } from '../../settings/hook/use-setting.hook';

export const useIsAskBudgieAvailable = (): boolean => {
    const isChatEnabled = useSetting('isAiChatEnabled');
    const model = useSetting('aiLanguageModel');
    const availability = useAtomValue(appleIntelligenceAvailabilityAtom);

    return isAiEnabled() && isChatEnabled && isAiLanguageModelUsable(model, availability);
};
