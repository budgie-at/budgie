import { useLingui } from '@lingui/react/macro';
import * as Effect from 'effect/Effect';

import { useSingleFlight } from '../../@generic/hook/use-single-flight.hook';
import { runConfirmedTransactionAction } from '../utils/run-confirmed-transaction-action.util';

import type { ConfirmAlertOptionsInterface } from '../../@generic/interface/confirm-alert-options.interface';
import type { EmptyFn } from '@rnw-community/shared';

const revertConsolidationEffect = (
    transactionId: number,
    confirmOptions: ConfirmAlertOptionsInterface,
    errorText: string,
    onSuccess?: EmptyFn
) =>
    Effect.gen(function* () {
        const isReverted = yield* runConfirmedTransactionAction(confirmOptions, errorText, transactionService =>
            transactionService.revertConsolidationByUser(transactionId)
        );

        if (isReverted) {
            onSuccess?.();
        }
    });

export const useRevertConsolidation = (transactionId: number, onSuccess?: EmptyFn, isRefund = false) => {
    const { t } = useLingui();

    const { run } = useSingleFlight();

    const revertConsolidation = () => {
        void run(
            revertConsolidationEffect(
                transactionId,
                {
                    title: isRefund ? t`Undo refund?` : t`Separate transactions?`,
                    message: isRefund
                        ? t`The refund and the purchase become separate entries again.`
                        : t`The merged transactions become separate entries again. Budgie won't merge them again.`,
                    confirmText: isRefund ? t`Undo Refund` : t`Separate`,
                    cancelText: t`Cancel`,
                    isDestructive: true
                },
                t`Could not separate transactions.`,
                onSuccess
            )
        );
    };

    return revertConsolidation;
};
