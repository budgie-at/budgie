import { useLocalSearchParams } from 'expo-router';

import { SingleStepMorphingSheet } from '../@generic/component/single-step-morphing-sheet/single-step-morphing-sheet';
import { useCloseOwnRoute } from '../@generic/hook/use-close-own-route.hook';
import { BudgetPeriodSummary } from '../budget/components/budget-period-summary/budget-period-summary';

export default function BudgetPeriodSummaryModal() {
    const { snapshotId } = useLocalSearchParams<{ snapshotId: string }>();
    const closeOwnRoute = useCloseOwnRoute();

    return (
        <SingleStepMorphingSheet onDismiss={closeOwnRoute}>
            <BudgetPeriodSummary snapshotId={Number(snapshotId)} />
        </SingleStepMorphingSheet>
    );
}
