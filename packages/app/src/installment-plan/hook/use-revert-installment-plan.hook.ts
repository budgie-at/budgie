import { InstallmentPlanService } from '@budgie/ledger';
import { i18n } from '@lingui/core';
import { msg } from '@lingui/core/macro';
import * as Effect from 'effect/Effect';

import { EmptyFn } from '@rnw-community/shared';

import { useSingleFlight } from '../../@generic/hook/use-single-flight.hook';
import { confirmAlert } from '../../@generic/utils/confirm-alert/confirm-alert.util';
import { showSuccessToast } from '../../@generic/utils/show-success-toast/show-success-toast';
import { toastOnFailure } from '../../@generic/utils/toast-on-failure.util';

const revertInstallmentPlan = (accountId: number, shouldConfirm: boolean, onReverted: EmptyFn) =>
    Effect.gen(function* () {
        if (shouldConfirm) {
            const isConfirmed = yield* confirmAlert({
                title: i18n._(msg`Undo pay in parts?`),
                message: i18n._(msg`Its payments become regular expenses again and the plan disappears. This can't be undone.`),
                confirmText: i18n._(msg`Undo`),
                cancelText: i18n._(msg`Cancel`),
                isDestructive: true
            });

            if (!isConfirmed) {
                return;
            }
        }

        yield* Effect.flatMap(InstallmentPlanService, installmentPlanService => installmentPlanService.revertExpense(accountId)).pipe(
            toastOnFailure(i18n._(msg`Could not undo.`), i18n._(msg`Please try again`))
        );
        yield* Effect.sync(() => {
            showSuccessToast(i18n._(msg`Plan reverted`));
            onReverted();
        });
    });

export const useRevertInstallmentPlan = () => {
    const { isLoading, run } = useSingleFlight();

    const revert = (accountId: number, onReverted: EmptyFn, shouldConfirm = true) =>
        void run(revertInstallmentPlan(accountId, shouldConfirm, onReverted));

    return { isLoading, revert };
};
