import { FinanceChatPhaseEnum, financeChatMessagesAtom, financeChatPhaseAtom } from '@budgie/finance-chat';
import { useEffect } from 'react';

import { isNotEmptyArray } from '@rnw-community/shared';

import { appAtomRegistry } from '../../../@generic/constant/app-atom-registry.constant';
import { useAppState } from '../../../@generic/hook/use-app-state.hook';
import { useAuthContext } from '../../../auth/context/auth.context';
import { runFinanceChatConversation } from '../../utils/run-finance-chat-conversation.util';

const hasActiveFinanceChatSession = (): boolean =>
    isNotEmptyArray(appAtomRegistry.get(financeChatMessagesAtom)) ||
    appAtomRegistry.get(financeChatPhaseAtom) !== FinanceChatPhaseEnum.IDLE;

export const FinanceChatSessionGuard = () => {
    const { isPinEnabled, isUnlocked } = useAuthContext();
    const isLocked = isPinEnabled && !isUnlocked;

    useAppState(isActive => {
        if (!hasActiveFinanceChatSession()) {
            return;
        }

        runFinanceChatConversation(service => (isActive ? service.resumeFromBackground() : service.markBackgrounded()));
    });

    useEffect(() => {
        if (isLocked && hasActiveFinanceChatSession()) {
            runFinanceChatConversation(service => service.reset);
        }
    }, [isLocked]);

    return null;
};
