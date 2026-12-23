import { SingleStepMorphingSheet } from '../@generic/component/single-step-morphing-sheet/single-step-morphing-sheet';
import { useCloseOwnRoute } from '../@generic/hook/use-close-own-route.hook';
import { FinanceChatModelSheetContent } from '../finance-chat/component/finance-chat-model-sheet-content/finance-chat-model-sheet-content';

export default function FinanceChatModelRoute() {
    const closeOwnRoute = useCloseOwnRoute('/finance-chat');

    return (
        <SingleStepMorphingSheet onDismiss={closeOwnRoute}>
            <FinanceChatModelSheetContent />
        </SingleStepMorphingSheet>
    );
}
