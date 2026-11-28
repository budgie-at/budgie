import { useEffect } from 'react';

import { useAppState } from '../../../@generic/hook/use-app-state.hook';
import { useAuthContext } from '../../../auth/context/auth.context';
import { runFinanceChatConversation } from '../../utils/run-finance-chat-conversation.util';

export const FinanceChatSessionGuard = () => {
    const { isPinEnabled, isUnlocked } = useAuthContext();
    const isLocked = isPinEnabled && !isUnlocked;

    useAppState(isActive => {
        runFinanceChatConversation(service => (isActive ? service.resumeFromBackground() : service.markBackgrounded()));
    });

    useEffect(() => {
        if (isLocked) {
            runFinanceChatConversation(service => service.reset);
        }
    }, [isLocked]);

    return null;
};
