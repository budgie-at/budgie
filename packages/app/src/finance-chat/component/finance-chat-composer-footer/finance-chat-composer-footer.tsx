import { LoadingContent } from '../../../@generic/component/loading-content/loading-content';
import { FinanceChatReadinessEnum } from '../../enum/finance-chat-readiness.enum';
import { useFinanceChatReadiness } from '../../hook/use-finance-chat-readiness.hook';
import { FinanceChatComposer } from '../finance-chat-composer/finance-chat-composer';
import { FinanceChatModelLoadingStatus } from '../finance-chat-model-loading-status/finance-chat-model-loading-status';

export const FinanceChatComposerFooter = () => {
    const isLoading = useFinanceChatReadiness() === FinanceChatReadinessEnum.MODEL_LOADING;

    return (
        <LoadingContent isLoading={isLoading} loadingIndicator={<FinanceChatModelLoadingStatus />}>
            <FinanceChatComposer />
        </LoadingContent>
    );
};
