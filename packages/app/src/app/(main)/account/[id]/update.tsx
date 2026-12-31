import { AccountDebtTypeEnum, AccountTypeEnum } from '@budgie/contracts';
import { Redirect, useLocalSearchParams } from 'expo-router';

import { isDefined } from '@rnw-community/shared';

import { EmptyScreen } from '../../../../@generic/component/empty-screen/empty-screen';
import { useCloseMissingRoute } from '../../../../@generic/hook/use-close-missing-route.hook';
import { IdParamInterface } from '../../../../@generic/interface/id-param.interface';
import { isViewOnlyRow } from '../../../../@generic/utils/is-view-only-row.util';
import { UpdateDebtAccount } from '../../../../account/component/update-debt-account/update-debt-account';
import { UpdateDepositAccount } from '../../../../account/component/update-deposit-account/update-deposit-account';
import { UpdateInstallmentPlanAccount } from '../../../../account/component/update-installment-plan-account/update-installment-plan-account';
import { UpdateLiabilityAccount } from '../../../../account/component/update-liability-account/update-liability-account';
import { useGetAccountByIdQuery } from '../../../../account/query/use-get-account-by-id.query';

export default function UpdateAccount() {
    const { id } = useLocalSearchParams<IdParamInterface>();
    const { account, isLoading } = useGetAccountByIdQuery(Number(id));

    useCloseMissingRoute(!isDefined(account) && !isLoading);

    if (!isDefined(account)) {
        return <EmptyScreen />;
    }

    if (isViewOnlyRow(account)) {
        const detailsHref = { pathname: '/account/[id]/details', params: { id } } as const;

        return <Redirect href={detailsHref} />;
    }

    if (account.debtType === AccountDebtTypeEnum.INSTALLMENT) {
        return <UpdateInstallmentPlanAccount account={account} />;
    }

    switch (account.type) {
        case AccountTypeEnum.DEBT:
            return <UpdateDebtAccount account={account} />;
        case AccountTypeEnum.DEPOSIT:
            return <UpdateDepositAccount account={account} />;
        case AccountTypeEnum.CASH:
        case AccountTypeEnum.BANK:
        case AccountTypeEnum.CRYPTO:
        case AccountTypeEnum.STOCKS:
        case AccountTypeEnum.SAVINGS:
        case AccountTypeEnum.BANK_SYNC:
        case AccountTypeEnum.CRYPTO_SYNC:
        default:
            return <UpdateLiabilityAccount account={account} />;
    }
}
