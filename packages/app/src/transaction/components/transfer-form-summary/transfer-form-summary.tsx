import { TransactionCreateInputInterface } from '@budgie/contracts';
import { useFormContext, useWatch } from 'react-hook-form';

import { isDefined, isNotEmptyString } from '@rnw-community/shared';

import { useStoredTransferSides } from '../../hook/use-stored-transfer-sides.hook';
import { useTransferAccounts } from '../../hook/use-transfer-accounts.hook';
import { CurrencyModePill } from '../currency-mode-pill/currency-mode-pill';
import { MccInfoRow } from '../mcc-info-row/mcc-info-row';
import { TransactionMerchantInput } from '../transaction-merchant-input/transaction-merchant-input';

interface Props {
    readonly currencyLabel: string | null;
    readonly onCurrencyPress: () => void;
}

export const TransferFormSummary = ({ currencyLabel, onCurrencyPress }: Props) => {
    const { control } = useFormContext<TransactionCreateInputInterface>();
    const title = useWatch({ control, name: 'title' });
    const { isOneSided } = useStoredTransferSides();
    const { fromAccount, toAccount } = useTransferAccounts();

    const route = isDefined(fromAccount) && isDefined(toAccount) ? `${fromAccount.title} → ${toAccount.title}` : '';
    const summary = isNotEmptyString(title) ? title : route;
    const transactionTitle = isOneSided ? <TransactionMerchantInput /> : summary;

    return (
        <MccInfoRow transactionTitle={transactionTitle} mccCategoryId={null}>
            {isNotEmptyString(currencyLabel) ? <CurrencyModePill label={currencyLabel} isFlipped onPress={onCurrencyPress} /> : null}
        </MccInfoRow>
    );
};
