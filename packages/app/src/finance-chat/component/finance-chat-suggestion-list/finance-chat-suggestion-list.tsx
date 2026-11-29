import { View } from 'react-native';

import { cn } from '../../../@generic/utils/cn.util';
import { FinanceChatReadinessEnum } from '../../enum/finance-chat-readiness.enum';
import { useFinanceChatReadiness } from '../../hook/use-finance-chat-readiness.hook';
import { FinanceChatSuggestionChip } from '../finance-chat-suggestion-chip/finance-chat-suggestion-chip';

import type { MessageDescriptor } from '@lingui/core';

interface Props {
    readonly descriptors: readonly MessageDescriptor[];
    readonly className?: string;
    readonly testID?: string;
}

export const FinanceChatSuggestionList = ({ descriptors, className, testID }: Props) => {
    const isDisabled = useFinanceChatReadiness() !== FinanceChatReadinessEnum.READY;

    return (
        <View className={cn('flex-row flex-wrap gap-[8px]', className)} testID={testID}>
            {descriptors.map((descriptor, index) => (
                <FinanceChatSuggestionChip key={descriptor.id} descriptor={descriptor} index={index} isDisabled={isDisabled} />
            ))}
        </View>
    );
};
