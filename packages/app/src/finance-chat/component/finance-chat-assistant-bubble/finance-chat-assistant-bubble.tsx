import { View } from 'react-native';

import type { ReactNode } from 'react';

interface Props {
    readonly children: ReactNode;
    readonly testID?: string;
}

export const FinanceChatAssistantBubble = ({ children, testID }: Props) => (
    <View className="items-start px-5xl py-[6px]" testID={testID}>
        <View className="max-w-[92%] gap-y-[8px] rounded-[18px] bg-surface-disc px-[14px] py-[10px]">{children}</View>
    </View>
);
