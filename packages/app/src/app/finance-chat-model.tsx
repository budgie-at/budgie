import { SingleStepMorphingSheet } from '../@generic/component/single-step-morphing-sheet/single-step-morphing-sheet';
import { FinanceChatModelSheetContent } from '../finance-chat/component/finance-chat-model-sheet-content/finance-chat-model-sheet-content';

export default function FinanceChatModelRoute() {
    return (
        <SingleStepMorphingSheet fallbackRoute="/finance-chat">
            <FinanceChatModelSheetContent />
        </SingleStepMorphingSheet>
    );
}
