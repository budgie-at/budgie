import { AiLanguageModelEnum } from '@budgie/contracts';
import { useAtomValue } from '@effect/atom-react/Hooks';

import { ScrollableSheetCard } from '../../../@generic/component/scrollable-sheet-card/scrollable-sheet-card';
import { MORPHING_SHEET_DESTINATION_HEIGHT_RATIO } from '../../../@generic/constant/morphing-sheet-height-ratio.constant';
import { appleIntelligenceAvailabilityAtom } from '../../../ai/constant/apple-intelligence-availability-atom.constant';
import { getAiLanguageModelOrder } from '../../../ai/utils/get-ai-language-model-order.util';
import { isAppleIntelligenceOffered } from '../../../ai/utils/is-apple-intelligence-offered.util';
import { FinanceChatSelector } from '../../selector/finance-chat.selector';
import { FinanceChatAppleModelCard } from '../finance-chat-apple-model-card/finance-chat-apple-model-card';
import { FinanceChatLiteModelCard } from '../finance-chat-lite-model-card/finance-chat-lite-model-card';
import { FinanceChatModelSheetHeader } from '../finance-chat-model-sheet-header/finance-chat-model-sheet-header';

const MODEL_CARD = {
    [AiLanguageModelEnum.APPLE_FOUNDATION]: FinanceChatAppleModelCard,
    [AiLanguageModelEnum.QWEN_1_7B]: FinanceChatLiteModelCard
} as const;

export const FinanceChatModelSheetContent = () => {
    const appleAvailability = useAtomValue(appleIntelligenceAvailabilityAtom);
    const isAppleOffered = isAppleIntelligenceOffered(appleAvailability);
    const models = getAiLanguageModelOrder(appleAvailability).filter(
        model => isAppleOffered || model !== AiLanguageModelEnum.APPLE_FOUNDATION
    );

    return (
        <ScrollableSheetCard
            header={<FinanceChatModelSheetHeader />}
            ratio={MORPHING_SHEET_DESTINATION_HEIGHT_RATIO}
            contentClassName="gap-y-lg px-3xl pb-3xl"
            testID={FinanceChatSelector.ModelSheet}
        >
            {models.map(model => {
                const ModelCard = MODEL_CARD[model];

                return <ModelCard key={model} />;
            })}
        </ScrollableSheetCard>
    );
};
