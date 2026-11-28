import { LoadingContent } from '../../../@generic/component/loading-content/loading-content';
import { FinanceChatReadinessEnum } from '../../enum/finance-chat-readiness.enum';
import { useFinanceChatReadiness } from '../../hook/use-finance-chat-readiness.hook';
import { FinanceChatAppleUnavailableCard } from '../finance-chat-apple-unavailable-card/finance-chat-apple-unavailable-card';
import { FinanceChatComposer } from '../finance-chat-composer/finance-chat-composer';
import { FinanceChatDownloadCard } from '../finance-chat-download-card/finance-chat-download-card';
import { FinanceChatEnableCard } from '../finance-chat-enable-card/finance-chat-enable-card';
import { FinanceChatModelErrorCard } from '../finance-chat-model-error-card/finance-chat-model-error-card';

export const FinanceChatFooterContent = () => {
    const readiness = useFinanceChatReadiness();

    switch (readiness) {
        case FinanceChatReadinessEnum.CHAT_DISABLED: {
            return <FinanceChatEnableCard />;
        }
        case FinanceChatReadinessEnum.MODEL_NOT_DOWNLOADED:
        case FinanceChatReadinessEnum.MODEL_DOWNLOADING: {
            return <FinanceChatDownloadCard />;
        }
        case FinanceChatReadinessEnum.MODEL_ERROR: {
            return <FinanceChatModelErrorCard />;
        }
        case FinanceChatReadinessEnum.APPLE_UNAVAILABLE: {
            return <FinanceChatAppleUnavailableCard />;
        }
        case FinanceChatReadinessEnum.MODEL_LOADING: {
            return (
                <LoadingContent isLoading>
                    <FinanceChatComposer />
                </LoadingContent>
            );
        }
        case FinanceChatReadinessEnum.READY:
        default: {
            return <FinanceChatComposer />;
        }
    }
};
