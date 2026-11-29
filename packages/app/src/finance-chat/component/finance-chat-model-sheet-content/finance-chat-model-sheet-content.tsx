import { ScrollableSheetCard } from '../../../@generic/component/scrollable-sheet-card/scrollable-sheet-card';
import { MORPHING_SHEET_DESTINATION_HEIGHT_RATIO } from '../../../@generic/constant/morphing-sheet-height-ratio.constant';
import { FinanceChatSelector } from '../../selector/finance-chat.selector';
import { FinanceChatAppleModelCard } from '../finance-chat-apple-model-card/finance-chat-apple-model-card';
import { FinanceChatLiteModelCard } from '../finance-chat-lite-model-card/finance-chat-lite-model-card';
import { FinanceChatModelSheetHeader } from '../finance-chat-model-sheet-header/finance-chat-model-sheet-header';

export const FinanceChatModelSheetContent = () => (
    <ScrollableSheetCard
        header={<FinanceChatModelSheetHeader />}
        ratio={MORPHING_SHEET_DESTINATION_HEIGHT_RATIO}
        contentClassName="gap-y-lg px-3xl pb-3xl"
        testID={FinanceChatSelector.ModelSheet}
    >
        <FinanceChatAppleModelCard />
        <FinanceChatLiteModelCard />
    </ScrollableSheetCard>
);
