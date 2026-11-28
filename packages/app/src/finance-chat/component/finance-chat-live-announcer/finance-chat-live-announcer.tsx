import { useAtomValue } from '@effect/atom-react/Hooks';
import { useLingui } from '@lingui/react/macro';
import { useEffect, useState } from 'react';

import { isDefined } from '@rnw-community/shared';

import { financeChatLiveToolAtom, financeChatMessagesAtom } from '../../constant/finance-chat-atoms.constant';
import { FINANCE_CHAT_TOOL_PROGRESS } from '../../constant/finance-chat-text.constant';
import { FinanceChatMessageKindEnum } from '../../enum/finance-chat-message-kind.enum';
import { announceForAccessibilityPolitely } from '../../utils/announce-for-accessibility-politely.util';

export const FinanceChatLiveAnnouncer = () => {
    const { t } = useLingui();
    const liveTool = useAtomValue(financeChatLiveToolAtom);
    const lastMessage = useAtomValue(financeChatMessagesAtom).at(-1);
    const [initialMessageId] = useState(lastMessage?.id ?? null);
    const toolLabel = isDefined(liveTool) ? t(FINANCE_CHAT_TOOL_PROGRESS[liveTool]) : null;
    const answerText =
        lastMessage?.kind === FinanceChatMessageKindEnum.ASSISTANT && lastMessage.id !== initialMessageId ? lastMessage.text : null;

    useEffect(() => {
        if (isDefined(toolLabel)) {
            announceForAccessibilityPolitely(toolLabel);
        }
    }, [toolLabel]);

    useEffect(() => {
        if (isDefined(answerText)) {
            announceForAccessibilityPolitely(answerText);
        }
    }, [answerText]);

    return null;
};
