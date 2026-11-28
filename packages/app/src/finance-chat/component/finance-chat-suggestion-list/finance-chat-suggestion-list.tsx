import { View } from 'react-native';

import { FINANCE_CHAT_SUGGESTIONS } from '../../constant/finance-chat-text.constant';
import { FinanceChatSuggestionChip } from '../finance-chat-suggestion-chip/finance-chat-suggestion-chip';

export const FinanceChatSuggestionList = () => (
    <View className="flex-row flex-wrap justify-center gap-[8px]">
        {FINANCE_CHAT_SUGGESTIONS.map((descriptor, index) => (
            <FinanceChatSuggestionChip key={descriptor.id} descriptor={descriptor} index={index} />
        ))}
    </View>
);
