import { LoadingContent } from '../../../@generic/component/loading-content/loading-content';
import { FinanceChatReadinessEnum } from '../../enum/finance-chat-readiness.enum';
import { useFinanceChatReadiness } from '../../hook/use-finance-chat-readiness.hook';
import { FinanceChatComposer } from '../finance-chat-composer/finance-chat-composer';
import { FinanceChatModelLoadingStatus } from '../finance-chat-model-loading-status/finance-chat-model-loading-status';

import type { FinanceGiftedMessageInterface } from '../../interface/finance-gifted-message.interface';
import type { InputToolbarProps } from 'react-native-gifted-chat';

interface Props {
    readonly toolbarProps: InputToolbarProps<FinanceGiftedMessageInterface>;
}

export const FinanceChatComposerFooter = ({ toolbarProps }: Props) => {
    const isLoading = useFinanceChatReadiness() === FinanceChatReadinessEnum.MODEL_LOADING;

    return (
        <LoadingContent isLoading={isLoading} loadingIndicator={<FinanceChatModelLoadingStatus />}>
            <FinanceChatComposer toolbarProps={toolbarProps} />
        </LoadingContent>
    );
};
