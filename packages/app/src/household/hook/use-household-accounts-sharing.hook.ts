import { useLingui } from '@lingui/react/macro';

import { useSingleFlight } from '../../@generic/hook/use-single-flight.hook';
import { toastOnFailure } from '../../@generic/utils/toast-on-failure.util';
import { updateHouseholdAccountSharing } from '../utils/update-household-account-sharing.util';

export const useHouseholdAccountsSharing = () => {
    const { t } = useLingui();
    const { run, isLoading } = useSingleFlight();

    const setShared = (accountIds: readonly number[], isShared: boolean) =>
        run(updateHouseholdAccountSharing(accountIds, isShared).pipe(toastOnFailure(t`Could not update sharing`)));

    return { setShared, isLoading };
};
