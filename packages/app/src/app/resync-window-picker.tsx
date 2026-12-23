import { SingleStepMorphingSheet } from '../@generic/component/single-step-morphing-sheet/single-step-morphing-sheet';
import { useCloseOwnRoute } from '../@generic/hook/use-close-own-route.hook';
import { useModalRoute } from '../@generic/hook/use-modal-route/use-modal-route.hook';
import { ResyncWindowPickerModalContent } from '../sync/component/resync-window-picker-modal-content/resync-window-picker-modal-content';

export default function ResyncWindowPickerModal() {
    const closeOwnRoute = useCloseOwnRoute();
    const { params: modalParams } = useModalRoute('/resync-window-picker');
    const accountId = modalParams?.accountId ?? 0;

    return (
        <SingleStepMorphingSheet onDismiss={closeOwnRoute}>
            <ResyncWindowPickerModalContent accountId={accountId} />
        </SingleStepMorphingSheet>
    );
}
