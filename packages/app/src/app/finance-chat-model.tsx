import { SingleStepMorphingSheet } from '../@generic/component/single-step-morphing-sheet/single-step-morphing-sheet';
import { goBackOrReplace } from '../@generic/utils/go-back-or-replace.util';
import { FinanceChatModelSheetContent } from '../finance-chat/component/finance-chat-model-sheet-content/finance-chat-model-sheet-content';

export default function FinanceChatModelRoute() {
    const handleDismissed = () => void goBackOrReplace('/finance-chat');

    return (
        <SingleStepMorphingSheet onDismiss={handleDismissed}>
            <FinanceChatModelSheetContent />
        </SingleStepMorphingSheet>
    );
}
