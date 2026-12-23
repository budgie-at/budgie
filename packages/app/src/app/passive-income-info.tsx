import { SingleStepMorphingSheet } from '../@generic/component/single-step-morphing-sheet/single-step-morphing-sheet';
import { useCloseOwnRoute } from '../@generic/hook/use-close-own-route.hook';
import { YieldInfoSheetContent } from '../yield/component/yield-info-sheet-content/yield-info-sheet-content';
import { useYieldScreenParams } from '../yield/hook/use-yield-screen-params.hook';

export default function PassiveIncomeInfoRoute() {
    const screenKey = useYieldScreenParams();

    const closeOwnRoute = useCloseOwnRoute('/passive-income');

    return (
        <SingleStepMorphingSheet onDismiss={closeOwnRoute}>
            <YieldInfoSheetContent screenKey={screenKey} />
        </SingleStepMorphingSheet>
    );
}
