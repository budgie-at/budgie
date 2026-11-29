import { useAtomValue } from '@effect/atom-react/Hooks';
import { useEffect, useRef } from 'react';

import { isEmptyArray } from '@rnw-community/shared';

import { StaticChromeLegendList } from '../../../@generic/component/static-chrome-legend-list/static-chrome-legend-list';
import { useReducedMotion } from '../../../@generic/hook/use-reduced-motion.hook';
import { financeChatLiveToolAtom, financeChatMessagesAtom, financeChatPhaseAtom } from '../../constant/finance-chat-atoms.constant';
import { useFinanceChatListBottomInset } from '../../hook/use-finance-chat-list-bottom-inset.hook';
import { FinanceChatSelector } from '../../selector/finance-chat.selector';
import { buildFinanceChatListItems } from '../../utils/build-finance-chat-list-items.util';
import { FinanceChatEmptyState } from '../finance-chat-empty-state/finance-chat-empty-state';
import { FinanceChatModelBanner } from '../finance-chat-model-banner/finance-chat-model-banner';
import { FinanceChatRow } from '../finance-chat-row/finance-chat-row';

import type { FinanceChatListItem } from '../../type/finance-chat-list-item.type';
import type { LegendListRef } from '@legendapp/list/react-native';

const keyExtractor = (item: FinanceChatListItem) => item.id;

const getItemType = (item: FinanceChatListItem) => item.kind;

const renderItem = ({ item }: { item: FinanceChatListItem }) => <FinanceChatRow item={item} />;

const LIST_STYLE = { flex: 1 };
const FILLED_CONTENT_STYLE = {};
const EMPTY_CONTENT_STYLE = { flexGrow: 1 };

export const FinanceChatMessageList = () => {
    const listRef = useRef<LegendListRef | null>(null);
    const messages = useAtomValue(financeChatMessagesAtom);
    const phase = useAtomValue(financeChatPhaseAtom);
    const liveTool = useAtomValue(financeChatLiveToolAtom);
    const isReducedMotion = useReducedMotion();
    const contentInsetBottom = useFinanceChatListBottomInset();
    const items = buildFinanceChatListItems(messages, phase, liveTool);
    const contentContainerStyle = isEmptyArray(items) ? EMPTY_CONTENT_STYLE : FILLED_CONTENT_STYLE;
    const maintainScrollAtEnd = { animated: !isReducedMotion };
    const lastItemId = items.at(-1)?.id;

    const handleListRef = (list: LegendListRef | null) => {
        listRef.current = list;
    };

    useEffect(() => {
        void listRef.current?.scrollToEnd({ animated: !isReducedMotion });
    }, [lastItemId, contentInsetBottom, isReducedMotion]);

    return (
        <StaticChromeLegendList
            style={LIST_STYLE}
            data={items}
            keyExtractor={keyExtractor}
            getItemType={getItemType}
            renderItem={renderItem}
            estimatedItemSize={72}
            contentContainerStyle={contentContainerStyle}
            contentInsetBottom={contentInsetBottom}
            maintainScrollAtEnd={maintainScrollAtEnd}
            ref={handleListRef}
            ListHeaderComponent={<FinanceChatModelBanner />}
            ListEmptyComponent={<FinanceChatEmptyState />}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="interactive"
            testID={FinanceChatSelector.List}
        />
    );
};
