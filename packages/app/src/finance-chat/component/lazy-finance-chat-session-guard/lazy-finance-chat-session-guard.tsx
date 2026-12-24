import { lazy } from 'react';

export const LazyFinanceChatSessionGuard = lazy(() =>
    import('../finance-chat-session-guard/finance-chat-session-guard').then(module => ({ default: module.FinanceChatSessionGuard }))
);
