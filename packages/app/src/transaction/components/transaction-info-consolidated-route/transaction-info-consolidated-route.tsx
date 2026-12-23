import { TransactionConsolidationTypeEnum, TransactionTypeEnum } from '@budgie/contracts';
import { Redirect } from 'expo-router';

import { getTransactionHref } from '../../utils/get-transaction-href.util';
import { RefundTransactionInfoContent } from '../refund-transaction-info-content/refund-transaction-info-content';
import { TransactionInfoPage } from '../transaction-info-page/transaction-info-page';

import type { TransactionWithRelationsEntityInterface } from '@budgie/contracts';
import type { EmptyFn } from '@rnw-community/shared';

interface Props {
    readonly transaction: TransactionWithRelationsEntityInterface;
    readonly parentTransaction: TransactionWithRelationsEntityInterface;
    readonly onRefundRemoved: EmptyFn;
}

export const TransactionInfoConsolidatedRoute = ({ transaction, parentTransaction, onRefundRemoved }: Props) => {
    if (transaction.type === TransactionTypeEnum.INCOME && transaction.consolidationType === TransactionConsolidationTypeEnum.REFUND) {
        return (
            <TransactionInfoPage>
                <RefundTransactionInfoContent transaction={transaction} parentTransaction={parentTransaction} onRemoved={onRefundRemoved} />
            </TransactionInfoPage>
        );
    }

    return <Redirect href={getTransactionHref(parentTransaction)} />;
};
