import { TransactionEntryTypeEnum } from '@budgie/contracts';
import { useFormContext, useFormState } from 'react-hook-form';

import { isDefined } from '@rnw-community/shared';

import { isIncomingTransferHalf } from '../utils/is-incoming-transfer-half.util';
import { isOneSidedTransfer } from '../utils/is-one-sided-transfer.util';

import type { TransactionCreateInputInterface } from '@budgie/contracts';

export const useStoredTransferSides = () => {
    const { control } = useFormContext<TransactionCreateInputInterface>();
    const { defaultValues } = useFormState({ control });

    return {
        isOneSided: isDefined(defaultValues) && isOneSidedTransfer(defaultValues),
        storedFromAccountId: defaultValues?.fromAccountId ?? null,
        isFeeOnDestination:
            isDefined(defaultValues) &&
            (isIncomingTransferHalf(defaultValues) ||
                defaultValues.entries?.some(
                    entry => entry?.type === TransactionEntryTypeEnum.FEE && entry.accountId === defaultValues.toAccountId
                ) === true)
    };
};
