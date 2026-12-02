import { isNotEmptyArray } from '@rnw-community/shared';

import { FinanceChatSourcesLine } from '../finance-chat-sources-line/finance-chat-sources-line';
import { FinanceChatToolProgressRow } from '../finance-chat-tool-progress-row/finance-chat-tool-progress-row';

import type { FinanceGiftedMessageInterface } from '../../interface/finance-gifted-message.interface';

interface Props {
    readonly message: FinanceGiftedMessageInterface;
}

export const FinanceChatBubbleCustomView = ({ message }: Props) => {
    if (message.isStreaming) {
        return <FinanceChatToolProgressRow />;
    }

    return isNotEmptyArray(message.sources) ? <FinanceChatSourcesLine sources={message.sources} /> : null;
};
