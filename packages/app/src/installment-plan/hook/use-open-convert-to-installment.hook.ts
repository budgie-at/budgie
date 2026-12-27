import { isExpenseTransaction } from '@budgie/contracts';
import { getTransactionCategoryEntries } from '@budgie/ledger';
import { useLingui } from '@lingui/react/macro';
import { router } from 'expo-router';

import { emptyFn, isDefined, isEmptyArray } from '@rnw-community/shared';

import { useOpenModal } from '../../@generic/hook/use-open-modal/use-open-modal.hook';
import { showActionToast } from '../../@generic/utils/show-action-toast/show-action-toast';

import { useRevertInstallmentPlan } from './use-revert-installment-plan.hook';

import type { TransactionWithRelationsEntityInterface } from '@budgie/contracts';

export const useOpenConvertToInstallment = (transaction: TransactionWithRelationsEntityInterface) => {
    const { t } = useLingui();
    const openConvertToInstallment = useOpenModal('/convert-to-installment');
    const { revert } = useRevertInstallmentPlan();
    const categoryEntries = getTransactionCategoryEntries(transaction.entries);
    const [sourceEntry, ...extraEntries] = categoryEntries;
    const isEligible =
        isExpenseTransaction(transaction) &&
        !isDefined(transaction.consolidationType) &&
        !isDefined(transaction.consolidationParentTransactionId) &&
        !isDefined(transaction.debtEvents.at(0)) &&
        isEmptyArray(extraEntries);

    if (!isEligible || !isDefined(sourceEntry)) {
        return null;
    }

    return () =>
        void openConvertToInstallment(
            {
                transactionId: transaction.id,
                title: transaction.title,
                amount: Math.abs(sourceEntry.amount),
                instrumentSymbol: sourceEntry.account.instrument.symbol,
                accountTitle: sourceEntry.account.title,
                operatedAt: transaction.operatedAt
            },
            (accountId, wasOnTop) => {
                if (isDefined(accountId)) {
                    showActionToast(t`Plan created`, { label: t`Undo`, onPress: () => void revert(accountId, emptyFn, false) });

                    if (wasOnTop) {
                        router.push({ pathname: '/account/[id]/details', params: { id: String(accountId) } });
                    }
                }
            }
        );
};
