import { FinanceChatMessageKindEnum, financeChatMessagesAtom } from '@budgie/finance-chat';
import { useAtomValue } from '@effect/atom-react/Hooks';
import { useLingui } from '@lingui/react/macro';

import { FINANCE_CHAT_SUGGESTIONS } from '../../constant/finance-chat-text.constant';
import { useIsLatestFinanceChatMessage } from '../../hook/use-is-latest-finance-chat-message.hook';
import { FinanceChatSelector } from '../../selector/finance-chat.selector';
import { FinanceChatSuggestionList } from '../finance-chat-suggestion-list/finance-chat-suggestion-list';

interface Props {
    readonly id: string;
}

const MAX_FOLLOW_UP_SUGGESTIONS = 3;

export const FinanceChatFollowUpSuggestions = ({ id }: Props) => {
    const { t } = useLingui();
    const isLatest = useIsLatestFinanceChatMessage(id);
    const messages = useAtomValue(financeChatMessagesAtom);
    const askedQuestions = new Set(messages.flatMap(message => (message.kind === FinanceChatMessageKindEnum.USER ? [message.text] : [])));
    const descriptors = FINANCE_CHAT_SUGGESTIONS.filter(descriptor => !askedQuestions.has(t(descriptor))).slice(
        0,
        MAX_FOLLOW_UP_SUGGESTIONS
    );

    if (!isLatest) {
        return null;
    }

    return (
        <FinanceChatSuggestionList descriptors={descriptors} className="px-5xl pt-[4px]" testID={FinanceChatSelector.FollowUpSuggestions} />
    );
};
