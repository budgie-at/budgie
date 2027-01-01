import { TransactionAssociationEnum, convertFromMicroUnits } from '@budgie/contracts';
import { getTransactionFeeEntries } from '@budgie/ledger';
import { useLingui } from '@lingui/react/macro';

import { isNotEmptyString } from '@rnw-community/shared';

import { useFormatInstrumentAmount } from '../../i18n/hook/use-format-instrument-amount.hook';

import type { TransactionWithRelationsEntityInterface } from '@budgie/contracts';

export const useTransactionFeeLabel = (
    transaction: Pick<TransactionWithRelationsEntityInterface, TransactionAssociationEnum.ENTRIES>
): string | null => {
    const { t } = useLingui();
    const formatInstrumentAmount = useFormatInstrumentAmount();

    const formattedAmount = getTransactionFeeEntries(transaction.entries)
        .map(({ account, amount }) =>
            formatInstrumentAmount(convertFromMicroUnits(amount), account.instrument.symbol, account.instrument.type)
        )
        .join(' + ');

    return isNotEmptyString(formattedAmount) ? t`Fee ${formattedAmount}` : null;
};
