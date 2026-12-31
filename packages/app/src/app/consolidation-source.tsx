import { isDefined } from '@rnw-community/shared';

import { SingleStepMorphingSheet } from '../@generic/component/single-step-morphing-sheet/single-step-morphing-sheet';
import { useModalRouteState } from '../@generic/hook/use-modal-route-state/use-modal-route-state.hook';
import { useModalRoute } from '../@generic/hook/use-modal-route/use-modal-route.hook';
import { ConsolidationSourceModalContent } from '../transaction/components/consolidation-source-modal-content/consolidation-source-modal-content';

export default function ConsolidationSourceModal() {
    const { params: currentParams } = useModalRoute('/consolidation-source');
    useModalRouteState(currentParams);

    if (!isDefined(currentParams)) {
        return null;
    }

    return (
        <SingleStepMorphingSheet>
            <ConsolidationSourceModalContent transactionId={currentParams.transactionId} />
        </SingleStepMorphingSheet>
    );
}
