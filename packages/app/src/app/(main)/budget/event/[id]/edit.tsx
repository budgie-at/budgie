import { Redirect, useLocalSearchParams } from 'expo-router';

import { isDefined, isPositiveNumber } from '@rnw-community/shared';

import { isViewOnlyRow } from '../../../../../@generic/utils/is-view-only-row.util';
import { BudgetEventForm } from '../../../../../budget/components/budget-event-form/budget-event-form';
import { BudgetMissingCurrencyGuard } from '../../../../../budget/components/budget-missing-currency-guard/budget-missing-currency-guard';
import { useGetEventBudgetQuery } from '../../../../../budget/query/use-get-event-budget.query';
import { useSetting } from '../../../../../settings/hook/use-setting.hook';

export default function BudgetEventEditScreen() {
    const { id } = useLocalSearchParams<{ id: string }>();
    const defaultInstrumentId = useSetting('defaultInstrumentId');
    const { budget } = useGetEventBudgetQuery(Number(id));

    if (isDefined(budget) && isViewOnlyRow(budget)) {
        const detailsHref = { pathname: '/budget/event/[id]', params: { id } } as const;

        return <Redirect href={detailsHref} />;
    }

    if (!isPositiveNumber(defaultInstrumentId)) {
        return <BudgetMissingCurrencyGuard />;
    }

    return <BudgetEventForm defaultInstrumentId={defaultInstrumentId} editingId={Number(id)} />;
}
