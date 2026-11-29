import { useAtomValue } from '@effect/atom-react/Hooks';

import { isAiEnabled } from '../../@generic/utils/is-ai-enabled.util';
import { useSetting } from '../../settings/hook/use-setting.hook';
import { financeChatAppleAvailabilityAtom } from '../constant/finance-chat-apple-availability-atom.constant';
import { isFinanceChatModelUsable } from '../utils/is-finance-chat-model-usable.util';

export const useIsAskBudgieAvailable = (): boolean => {
    const isChatEnabled = useSetting('isAiChatEnabled');
    const model = useSetting('financeChatModel');
    const availability = useAtomValue(financeChatAppleAvailabilityAtom);

    return isAiEnabled() && isChatEnabled && isFinanceChatModelUsable(model, availability);
};
