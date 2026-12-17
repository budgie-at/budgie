import { HouseholdShareService } from '@budgie/cloud-sync';
import { t } from '@lingui/core/macro';
import * as Effect from 'effect/Effect';

import { confirmAlert } from '../../@generic/utils/confirm-alert/confirm-alert.util';

export const updateHouseholdAccountSharing = Effect.fn('updateHouseholdAccountSharing')(function* (
    accountIds: readonly number[],
    isShared: boolean
) {
    const service = yield* HouseholdShareService;

    if (!isShared) {
        return yield* service.unshareAccounts(accountIds);
    }

    yield* service.shareAccountsWithConfirmation(
        accountIds,
        confirmAlert({
            title: t`Share all related accounts?`,
            message: t`Your family will be able to see and edit every selected account, its parent account, all sub-accounts in each group and their transactions.`,
            confirmText: t`Share related accounts`,
            cancelText: t`Don’t share`
        })
    );
});
