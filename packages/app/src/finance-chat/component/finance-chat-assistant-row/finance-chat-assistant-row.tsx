import { isNotEmptyArray } from '@rnw-community/shared';

import { FinanceChatSelector } from '../../selector/finance-chat.selector';
import { FinanceChatAssistantBubble } from '../finance-chat-assistant-bubble/finance-chat-assistant-bubble';
import { FinanceChatBubbleText } from '../finance-chat-bubble-text/finance-chat-bubble-text';
import { FinanceChatSourcesLine } from '../finance-chat-sources-line/finance-chat-sources-line';

import type { FinanceChatSourceInterface } from '@budgie/finance-chat';

interface Props {
    readonly text: string;
    readonly sources: readonly FinanceChatSourceInterface[];
}

export const FinanceChatAssistantRow = ({ text, sources }: Props) => (
    <FinanceChatAssistantBubble testID={FinanceChatSelector.AssistantRow}>
        <FinanceChatBubbleText text={text} className="text-primary" />
        {isNotEmptyArray(sources) ? <FinanceChatSourcesLine sources={sources} /> : null}
    </FinanceChatAssistantBubble>
);
