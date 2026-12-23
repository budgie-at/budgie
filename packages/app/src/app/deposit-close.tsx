import { isDefined } from '@rnw-community/shared';

import { SingleStepMorphingSheet } from '../@generic/component/single-step-morphing-sheet/single-step-morphing-sheet';
import { useCloseOwnRoute } from '../@generic/hook/use-close-own-route.hook';
import { useModalRoute } from '../@generic/hook/use-modal-route/use-modal-route.hook';
import { DepositCloseSheetContent } from '../account/component/deposit-close-sheet-content/deposit-close-sheet-content';

export default function DepositCloseModal() {
    const closeOwnRoute = useCloseOwnRoute();
    const { params: modalParams } = useModalRoute('/deposit-close');

    if (!isDefined(modalParams)) {
        return null;
    }

    return (
        <SingleStepMorphingSheet onDismiss={closeOwnRoute}>
            <DepositCloseSheetContent
                depositAccountId={modalParams.depositAccountId}
                destinationAccountId={modalParams.destinationAccountId}
            />
        </SingleStepMorphingSheet>
    );
}
