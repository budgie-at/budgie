import { Redirect } from 'expo-router';

import { isViewOnlyRow } from '../../../../@generic/utils/is-view-only-row.util';
import { StartDepositAccount } from '../../../../account/component/start-deposit-account/start-deposit-account';
import { TransactionInfoRoute } from '../../../../transaction/components/transaction-info-route/transaction-info-route';
import { getTransactionHref } from '../../../../transaction/utils/get-transaction-href.util';

export default function StartDepositRoute() {
    return (
        <TransactionInfoRoute>
            {transaction =>
                isViewOnlyRow(transaction) ? (
                    <Redirect href={getTransactionHref(transaction)} />
                ) : (
                    <StartDepositAccount transaction={transaction} />
                )
            }
        </TransactionInfoRoute>
    );
}
