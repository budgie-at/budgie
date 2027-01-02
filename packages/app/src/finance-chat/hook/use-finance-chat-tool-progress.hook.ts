import { FinanceChatToolEnum, financeChatLiveInsightKindAtom, financeChatLiveToolAtom } from '@budgie/finance-chat';
import { useAtomValue } from '@effect/atom-react/Hooks';
import { useLingui } from '@lingui/react/macro';

import { isDefined } from '@rnw-community/shared';

import { FINANCE_CHAT_TOOL_PROGRESS } from '../constant/finance-chat-text.constant';

export const useFinanceChatToolProgress = (): string | null => {
    const { t } = useLingui();
    const liveTool = useAtomValue(financeChatLiveToolAtom);
    const liveInsightKind = useAtomValue(financeChatLiveInsightKindAtom);

    if (!isDefined(liveTool)) {
        return null;
    }

    return t(FINANCE_CHAT_TOOL_PROGRESS[isDefined(liveInsightKind) ? FinanceChatToolEnum.MONEY_CHECK : liveTool]);
};
