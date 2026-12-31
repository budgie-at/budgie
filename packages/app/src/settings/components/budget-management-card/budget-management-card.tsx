import { UserIconNameEnum } from '@budgie/contracts';
import { useLingui } from '@lingui/react/macro';
import { router } from 'expo-router';

import { isDefined } from '@rnw-community/shared';

import { isViewOnlyRow } from '../../../@generic/utils/is-view-only-row.util';
import { SettingsPageSelector } from '../../../app/(tabs)/settings/settings-page.selector';
import { useGetActiveBudgetQuery } from '../../../budget/query/use-get-active-budget.query';
import { SettingsRowAccessory } from '../settings-row-accessory/settings-row-accessory';
import { SettingsRow } from '../settings-row/settings-row';

export const BudgetManagementCard = () => {
    const { t } = useLingui();
    const { budget, isLoading: isBudgetLoading } = useGetActiveBudgetQuery();

    const ownBudget = isDefined(budget) && !isViewOnlyRow(budget) ? budget : null;

    const handlePress = () => {
        if (isDefined(ownBudget)) {
            void router.push({ pathname: '/budget/edit', params: { id: String(ownBudget.id) } });

            return;
        }

        void router.push('/budget/create');
    };

    const budgetValue = isDefined(ownBudget) ? ownBudget.name : t`None yet`;
    const title = isDefined(budget) && !isDefined(ownBudget) ? t`Your budget` : t`Active budget`;

    return (
        <SettingsRow
            onPress={handlePress}
            titleTestID={SettingsPageSelector.BudgetManagementCard}
            title={title}
            icon={UserIconNameEnum.PiggyBank}
            variant="ghost"
            right={<SettingsRowAccessory value={budgetValue} isLoading={isBudgetLoading} />}
        />
    );
};
