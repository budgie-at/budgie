import { createLazyServiceLoader } from '../../@generic/utils/create-lazy-service-loader.util';

export const withFinanceChatConversationService = createLazyServiceLoader(
    () => Promise.all([import('@budgie/finance-chat'), import('../layer/finance-chat.layer')]),
    ([{ FinanceChatConversationService }, { financeChatLayer }]) => ({
        service: FinanceChatConversationService,
        layer: financeChatLayer
    })
);
