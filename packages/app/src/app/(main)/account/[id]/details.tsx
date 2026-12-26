import { useFocusEffect, useLocalSearchParams } from 'expo-router';

import { isDefined } from '@rnw-community/shared';

import { GroupedSurface } from '../../../../@generic/component/grouped-surface/grouped-surface';
import { RevealGate } from '../../../../@generic/component/reveal-gate/reveal-gate';
import { useCloseOwnRoute } from '../../../../@generic/hook/use-close-own-route.hook';
import { IdParamInterface } from '../../../../@generic/interface/id-param.interface';
import { AccountDetailsContent } from '../../../../account/component/account-details-content/account-details-content';
import { useAccountBalanceQuery } from '../../../../account/query/use-account-balance.query';
import { useGetAccountByIdQuery } from '../../../../account/query/use-get-account-by-id.query';

import { AccountDetailsSelector } from './account-details.selector';

export default function AccountDetails() {
    const closeOwnRoute = useCloseOwnRoute();
    const id = Number(useLocalSearchParams<IdParamInterface>().id);

    const { account, isLoading } = useGetAccountByIdQuery(id);
    const { balance } = useAccountBalanceQuery(id);

    const isMissing = !isDefined(account) && !isLoading;

    useFocusEffect(() => {
        if (isMissing) {
            closeOwnRoute();
        }
    });

    if (isMissing) {
        return null;
    }

    return (
        <GroupedSurface testID={AccountDetailsSelector.Page}>
            <RevealGate isLoading={!isDefined(account)}>
                {isDefined(account) ? <AccountDetailsContent account={account} balance={balance} /> : null}
            </RevealGate>
        </GroupedSurface>
    );
}
