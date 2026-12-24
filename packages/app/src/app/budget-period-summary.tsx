import { useLocalSearchParams } from 'expo-router';

import { SingleStepMorphingSheet } from '../@generic/component/single-step-morphing-sheet/single-step-morphing-sheet';
import { BudgetPeriodSummary } from '../budget/components/budget-period-summary/budget-period-summary';

export default function BudgetPeriodSummaryModal() {
    const { snapshotId } = useLocalSearchParams<{ snapshotId: string }>();

    return (
        <SingleStepMorphingSheet>
            <BudgetPeriodSummary snapshotId={Number(snapshotId)} />
        </SingleStepMorphingSheet>
    );
}
