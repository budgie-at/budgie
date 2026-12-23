import { SingleStepMorphingSheet } from '../@generic/component/single-step-morphing-sheet/single-step-morphing-sheet';
import { useCloseOwnRoute } from '../@generic/hook/use-close-own-route.hook';
import { useModalRoute } from '../@generic/hook/use-modal-route/use-modal-route.hook';
import { BankIntegrationKeyModalContent } from '../sync/component/bank-integration-key-modal-content/bank-integration-key-modal-content';

export default function BankIntegrationKeyModal() {
    const closeOwnRoute = useCloseOwnRoute();
    const { params: modalParams } = useModalRoute('/bank-integration-key');
    const integrationId = modalParams ?? 0;

    return (
        <SingleStepMorphingSheet onDismiss={closeOwnRoute}>
            <BankIntegrationKeyModalContent integrationId={integrationId} />
        </SingleStepMorphingSheet>
    );
}
