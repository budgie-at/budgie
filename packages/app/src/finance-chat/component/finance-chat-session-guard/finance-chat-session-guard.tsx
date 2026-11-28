import { logAndContinue } from '@budgie/contracts';
import * as Effect from 'effect/Effect';
import { useEffect } from 'react';

import { useAppState } from '../../../@generic/hook/use-app-state.hook';
import { appRuntime } from '../../../@generic/runtime/app.runtime';
import { useAuthContext } from '../../../auth/context/auth.context';
import { FinanceChatConversationService } from '../../service/finance-chat-conversation.service';

export const FinanceChatSessionGuard = () => {
    const { isPinEnabled, isUnlocked } = useAuthContext();
    const isLocked = isPinEnabled && !isUnlocked;

    useAppState(isActive => {
        appRuntime.runFork(
            logAndContinue(
                Effect.flatMap(FinanceChatConversationService, service =>
                    isActive ? service.resumeFromBackground() : service.markBackgrounded()
                )
            )
        );
    });

    useEffect(() => {
        if (isLocked) {
            appRuntime.runFork(logAndContinue(Effect.flatMap(FinanceChatConversationService, service => service.reset())));
        }
    }, [isLocked]);

    return null;
};
