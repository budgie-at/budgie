import { View } from 'react-native';

import { FinanceChatSelector } from '../../selector/finance-chat.selector';
import { FinanceChatBubbleText } from '../finance-chat-bubble-text/finance-chat-bubble-text';

interface Props {
    readonly text: string;
}

export const FinanceChatUserRow = ({ text }: Props) => (
    <View className="items-end px-5xl py-[6px]" testID={FinanceChatSelector.UserRow}>
        <View className="max-w-[85%] rounded-[18px] bg-primary px-[14px] py-[10px]">
            <FinanceChatBubbleText text={text} className="text-primary-reverse" />
        </View>
    </View>
);
