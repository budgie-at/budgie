import { useAtomValue } from '@effect/atom-react/Hooks';

import { isEmptyArray } from '@rnw-community/shared';

import { StaticChromeLegendList } from '../../../@generic/component/static-chrome-legend-list/static-chrome-legend-list';
import { useReducedMotion } from '../../../@generic/hook/use-reduced-motion.hook';
import { financeChatLiveToolAtom, financeChatMessagesAtom, financeChatPhaseAtom } from '../../constant/finance-chat-atoms.constant';
import { FinanceChatSelector } from '../../selector/finance-chat.selector';
import { buildFinanceChatListItems } from '../../utils/build-finance-chat-list-items.util';
import { FinanceChatEmptyState } from '../finance-chat-empty-state/finance-chat-empty-state';
import { FinanceChatModelBanner } from '../finance-chat-model-banner/finance-chat-model-banner';
import { FinanceChatRow } from '../finance-chat-row/finance-chat-row';

import type { FinanceChatListItem } from '../../type/finance-chat-list-item.type';

const keyExtractor = (item: FinanceChatListItem) => item.id;

const getItemType = (item: FinanceChatListItem) => item.kind;

const renderItem = ({ item }: { item: FinanceChatListItem }) => <FinanceChatRow item={item} />;

const LIST_STYLE = { flex: 1 };
const FILLED_CONTENT_STYLE = { paddingBottom: 12 };
const EMPTY_CONTENT_STYLE = { flexGrow: 1 };

export const FinanceChatMessageList = () => {
    const messages = useAtomValue(financeChatMessagesAtom);
    const phase = useAtomValue(financeChatPhaseAtom);
    const liveTool = useAtomValue(financeChatLiveToolAtom);
    const isReducedMotion = useReducedMotion();
    const items = buildFinanceChatListItems(messages, phase, liveTool);
    const contentContainerStyle = isEmptyArray(items) ? EMPTY_CONTENT_STYLE : FILLED_CONTENT_STYLE;
    const maintainScrollAtEnd = { animated: !isReducedMotion };

    return (
        <StaticChromeLegendList
            style={LIST_STYLE}
            data={items}
            keyExtractor={keyExtractor}
            getItemType={getItemType}
            renderItem={renderItem}
            estimatedItemSize={72}
            contentContainerStyle={contentContainerStyle}
            maintainScrollAtEnd={maintainScrollAtEnd}
            ListHeaderComponent={<FinanceChatModelBanner />}
            ListEmptyComponent={<FinanceChatEmptyState />}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="interactive"
            testID={FinanceChatSelector.List}
        />
    );
};
