import { View } from 'react-native';

import { IS_VIEW_COLLAPSABLE } from '../../../@generic/constant/is-view-collapsable.constant';
import { cn } from '../../../@generic/utils/cn.util';
import { FinanceChatSuggestionChip } from '../finance-chat-suggestion-chip/finance-chat-suggestion-chip';

import type { MessageDescriptor } from '@lingui/core';

interface Props {
    readonly descriptors: readonly MessageDescriptor[];
    readonly isReady: boolean;
}

export const FinanceChatSuggestionList = ({ descriptors, isReady }: Props) => {
    const pointerEvents = isReady ? 'auto' : 'none';
    const importantForAccessibility = isReady ? 'auto' : 'no-hide-descendants';
    const isHidden = !isReady;

    return (
        <View
            collapsable={IS_VIEW_COLLAPSABLE}
            className={cn('flex-row flex-wrap justify-center gap-[8px]', isHidden && 'opacity-0')}
            pointerEvents={pointerEvents}
            accessibilityElementsHidden={isHidden}
            importantForAccessibility={importantForAccessibility}
        >
            {descriptors.map((descriptor, index) => (
                <FinanceChatSuggestionChip key={descriptor.id} descriptor={descriptor} index={index} />
            ))}
        </View>
    );
};
