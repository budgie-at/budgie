import { FinanceChatMessageKindEnum, financeChatLiveToolAtom, financeChatMessagesAtom } from '@budgie/finance-chat';
import { useAtomValue } from '@effect/atom-react/Hooks';
import { useLingui } from '@lingui/react/macro';
import { useEffect, useState } from 'react';

import { isDefined } from '@rnw-community/shared';

import { useIsAmountProtected } from '../../../@generic/hook/use-is-amount-protected.hook';
import { FINANCE_CHAT_TOOL_PROGRESS } from '../../constant/finance-chat-text.constant';
import { useFinanceChatReadyAnnouncement } from '../../hook/use-finance-chat-ready-announcement.hook';
import { announceForAccessibilityPolitely } from '../../utils/announce-for-accessibility-politely.util';
import { getFinanceChatAnnouncement } from '../../utils/get-finance-chat-announcement.util';

export const FinanceChatLiveAnnouncer = () => {
    const { t } = useLingui();
    const isAmountProtected = useIsAmountProtected();
    const liveTool = useAtomValue(financeChatLiveToolAtom);
    const lastMessage = useAtomValue(financeChatMessagesAtom).at(-1);
    const [initialMessageId] = useState(lastMessage?.id ?? null);
    const toolLabel = isDefined(liveTool) ? t(FINANCE_CHAT_TOOL_PROGRESS[liveTool]) : null;
    const isNewMessage = isDefined(lastMessage) && lastMessage.id !== initialMessageId;
    const isProtectedAnswer = isAmountProtected && lastMessage?.kind === FinanceChatMessageKindEnum.ASSISTANT;
    const answerText = isNewMessage && !isProtectedAnswer ? getFinanceChatAnnouncement(lastMessage, t) : null;

    useFinanceChatReadyAnnouncement();

    useEffect(() => {
        if (isDefined(toolLabel)) {
            announceForAccessibilityPolitely(toolLabel);
        }
    }, [toolLabel]);

    useEffect(() => {
        if (isDefined(answerText)) {
            announceForAccessibilityPolitely(answerText);
        }
    }, [answerText, lastMessage?.id]);

    return null;
};
