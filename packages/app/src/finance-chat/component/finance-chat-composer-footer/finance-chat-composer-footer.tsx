import { FINANCE_CHAT_DOWNLOAD_READINESS } from '../../constant/finance-chat-download-readiness.constant';
import { useFinanceChatReadiness } from '../../hook/use-finance-chat-readiness.hook';
import { FinanceChatComposer } from '../finance-chat-composer/finance-chat-composer';
import { FinanceChatDownloadCard } from '../finance-chat-download-card/finance-chat-download-card';

import type { FinanceGiftedMessageInterface } from '../../interface/finance-gifted-message.interface';
import type { InputToolbarProps } from 'react-native-gifted-chat';

interface Props {
    readonly toolbarProps: InputToolbarProps<FinanceGiftedMessageInterface>;
}

export const FinanceChatComposerFooter = ({ toolbarProps }: Props) => {
    const readiness = useFinanceChatReadiness();

    return (
        <>
            {FINANCE_CHAT_DOWNLOAD_READINESS.has(readiness) ? <FinanceChatDownloadCard /> : null}
            <FinanceChatComposer toolbarProps={toolbarProps} />
        </>
    );
};
