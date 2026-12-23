import { TransactionTypeEnum } from '@budgie/contracts';
import { Redirect, useFocusEffect, useIsFocused, useLocalSearchParams } from 'expo-router';

import { isDefined } from '@rnw-community/shared';

import { useCloseOwnRoute } from '../../../@generic/hook/use-close-own-route.hook';
import { IdParamInterface } from '../../../@generic/interface/id-param.interface';
import { parsePositiveRouteParam } from '../../../@generic/utils/parse-positive-route-param.util';
import { useGetTransactionByIdQuery } from '../../query/use-get-transaction-by-id.query';
import { getTransactionHref } from '../../utils/get-transaction-href.util';
import { TransactionInfoConsolidatedRoute } from '../transaction-info-consolidated-route/transaction-info-consolidated-route';

import type { TransactionWithRelationsEntityInterface } from '@budgie/contracts';
import type { ReactNode } from 'react';

interface Props {
    readonly transactionType?: TransactionTypeEnum;
    readonly children: (transaction: TransactionWithRelationsEntityInterface) => ReactNode;
}

export const TransactionInfoRoute = ({ children, transactionType }: Props) => {
    const isFocused = useIsFocused();
    const closeOwnRoute = useCloseOwnRoute();
    const { id } = useLocalSearchParams<IdParamInterface>();
    const transactionId = parsePositiveRouteParam(id);
    const { transaction, isLoading } = useGetTransactionByIdQuery(transactionId);
    const { transaction: parentTransaction, isLoading: isParentLoading } = useGetTransactionByIdQuery(
        isDefined(transaction) ? transaction.consolidationParentTransactionId : null
    );

    const isMissing = !isLoading && (!isDefined(transactionId) || !isDefined(transaction));

    useFocusEffect(() => {
        if (isMissing) {
            closeOwnRoute();
        }
    });

    if (isLoading || !isDefined(transactionId) || !isDefined(transaction)) {
        return null;
    }

    if (isDefined(transaction.consolidationParentTransactionId)) {
        return isParentLoading || !isDefined(parentTransaction) ? null : (
            <TransactionInfoConsolidatedRoute
                transaction={transaction}
                parentTransaction={parentTransaction}
                onRefundRemoved={closeOwnRoute}
            />
        );
    }

    if (
        transaction.type === TransactionTypeEnum.ADJUSTMENT ||
        (isFocused && isDefined(transactionType) && transaction.type !== transactionType)
    ) {
        return <Redirect href={getTransactionHref(transaction)} />;
    }

    return children(transaction);
};
