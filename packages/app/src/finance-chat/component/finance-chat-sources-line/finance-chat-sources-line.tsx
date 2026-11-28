import { View } from 'react-native';

import { FinanceChatSelector } from '../../selector/finance-chat.selector';
import { FinanceChatSourceLine } from '../finance-chat-source-line/finance-chat-source-line';

import type { FinanceChatSourceInterface } from '@budgie/ai';

interface Props {
    readonly sources: readonly FinanceChatSourceInterface[];
}

export const FinanceChatSourcesLine = ({ sources }: Props) => (
    <View className="gap-y-[2px]" testID={FinanceChatSelector.Sources}>
        {sources.map(source => (
            <FinanceChatSourceLine key={`${source.tool}-${source.resolvedPeriod}-${source.resolvedNames.join(',')}`} source={source} />
        ))}
    </View>
);
