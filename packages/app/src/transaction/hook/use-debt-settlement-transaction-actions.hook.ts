import { AccountTypeEnum, DebtEventAssociationEnum, TransactionTypeEnum, logAndContinue } from '@budgie/contracts';
import { AccountService, TransactionDebtSettlementService } from '@budgie/ledger';
import { useLingui } from '@lingui/react/macro';
import * as Effect from 'effect/Effect';
import { useState } from 'react';
import Toast from 'react-native-toast-message';

import { isDefined } from '@rnw-community/shared';

import { useOpenModal } from '../../@generic/hook/use-open-modal/use-open-modal.hook';
import { appRuntime } from '../../@generic/runtime/app.runtime';
import { toastOnFailure } from '../../@generic/utils/toast-on-failure.util';

import type { DebtSettlementAccountInterface } from '../interface/debt-settlement-account.interface';
import type { DebtSettlementTransactionActionsParamsInterface } from '../interface/debt-settlement-transaction-actions-params.interface';

const attachDebtSettlementEffect = (
    transactionId: number,
    debtAccountId: number,
    onAttached: (debtAccount: DebtSettlementAccountInterface) => void
) =>
    Effect.gen(function* () {
        const accountService = yield* AccountService;
        const transactionDebtSettlementService = yield* TransactionDebtSettlementService;
        const debtAccount = yield* accountService.findByIdOrFail(debtAccountId);

        yield* transactionDebtSettlementService.attach({ transactionId, debtAccountId });

        onAttached(debtAccount);
    });

export const useDebtSettlementTransactionActions = ({
    transaction,
    transactionId,
    transactionAccountId,
    debtType
}: DebtSettlementTransactionActionsParamsInterface) => {
    const { t } = useLingui();
    const openAccountSelector = useOpenModal('/account-selector');
    const transactionDebtEvent = transaction.debtEvents.at(0);
    const transactionDebtSettlementAccount = transactionDebtEvent?.[DebtEventAssociationEnum.DEBT_ACCOUNT] ?? null;
    const [localDebtSettlementAccount, setLocalDebtSettlementAccount] = useState<DebtSettlementAccountInterface | null>(
        transactionDebtSettlementAccount
    );
    const hasDebtSettlement = isDefined(localDebtSettlementAccount);

    const handleOpenDebtSettlement = () => {
        if (transaction.type !== TransactionTypeEnum.EXPENSE && transaction.type !== TransactionTypeEnum.INCOME) {
            Toast.show({ type: 'error', text1: t`Could not attach debt` });

            return;
        }

        openAccountSelector(
            {
                includeAccountTypes: [AccountTypeEnum.DEBT],
                excludeAccountId: transactionAccountId ?? 0,
                ...(isDefined(debtType) && { debtType }),
                emptyStateDescription: t`Create a debt account first.`,
                showDebtTotal: true
            },
            debtAccountId => {
                if (isDefined(debtAccountId)) {
                    appRuntime.runFork(
                        logAndContinue(
                            attachDebtSettlementEffect(transactionId, debtAccountId, setLocalDebtSettlementAccount).pipe(
                                toastOnFailure(t`Could not attach debt`)
                            )
                        )
                    );
                }
            }
        );
    };

    const handleDetachDebtSettlement = () =>
        void appRuntime.runFork(
            logAndContinue(
                Effect.flatMap(TransactionDebtSettlementService, transactionDebtSettlementService =>
                    transactionDebtSettlementService.detach(transactionId)
                ).pipe(
                    Effect.tap(() => Effect.sync(() => void setLocalDebtSettlementAccount(null))),
                    toastOnFailure(t`Could not update transaction.`)
                )
            )
        );

    return {
        handleOpenDebtSettlement,
        handleDetachDebtSettlement,
        hasDebtSettlement,
        debtSettlementAccount: localDebtSettlementAccount
    };
};
