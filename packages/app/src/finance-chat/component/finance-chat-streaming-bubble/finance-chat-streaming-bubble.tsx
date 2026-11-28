import { useAtomValue } from '@effect/atom-react/Hooks';
import { useLingui } from '@lingui/react/macro';

import { isNotEmptyString } from '@rnw-community/shared';

import { financeChatLiveTextAtom } from '../../constant/finance-chat-atoms.constant';
import { FinanceChatSelector } from '../../selector/finance-chat.selector';
import { FinanceChatAssistantBubble } from '../finance-chat-assistant-bubble/finance-chat-assistant-bubble';
import { FinanceChatBubbleText } from '../finance-chat-bubble-text/finance-chat-bubble-text';

export const FinanceChatStreamingBubble = () => {
    const { t } = useLingui();
    const text = useAtomValue(financeChatLiveTextAtom);
    const visibleText = isNotEmptyString(text) ? text : t`Thinking…`;

    return (
        <FinanceChatAssistantBubble testID={FinanceChatSelector.StreamingRow}>
            <FinanceChatBubbleText text={visibleText} className="text-primary" />
        </FinanceChatAssistantBubble>
    );
};
