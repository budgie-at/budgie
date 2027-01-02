import { TransactionEntryTypeEnum } from '@budgie/contracts';
import { useLingui } from '@lingui/react/macro';
import { useFormContext, useWatch } from 'react-hook-form';

import { isDefined, isNotEmptyArray } from '@rnw-community/shared';

import { useOpenModal } from '../../@generic/hook/use-open-modal/use-open-modal.hook';
import { getTransferFeeFields } from '../utils/get-transfer-fee-fields.util';
import { replaceTransferFee } from '../utils/replace-transfer-fee.util';

import type { ColorPaletteVariant } from '../../@generic/type/color-palette-variant.type';
import type { useTransferAccounts } from './use-transfer-accounts.hook';
import type { InstrumentEntityInterface, TransactionCreateInputInterface } from '@budgie/contracts';

interface UseTransferFeesConfig {
    readonly accounts: ReturnType<typeof useTransferAccounts>;
    readonly isIncoming: boolean;
    readonly storedEntries: Parameters<typeof getTransferFeeFields>[1];
    readonly defaultInstrument: Pick<InstrumentEntityInterface, 'symbol' | 'type'>;
    readonly variant: ColorPaletteVariant;
}

export const useTransferFees = ({ accounts, isIncoming, storedEntries, defaultInstrument, variant }: UseTransferFeesConfig) => {
    const { t } = useLingui();
    const { control, getValues, setValue } = useFormContext<TransactionCreateInputInterface>();
    const entries = useWatch({ control, name: 'entries' });
    const openFee = useOpenModal('/transaction-fee');
    const fees = getTransferFeeFields(entries, storedEntries);
    const fields = isNotEmptyArray(fees)
        ? fees
        : [{ entry: null, index: entries.length, isDestination: isIncoming, thirdAccountId: null, thirdInstrument: null }];

    fields.sort((left, right) => Number(left.isDestination) - Number(right.isDestination));

    return fields.flatMap(({ entry, index, isDestination, thirdAccountId, thirdInstrument }) => {
        const account = isDestination ? accounts.toAccount : accounts.fromAccount;
        const instrument = isDefined(thirdAccountId) ? thirdInstrument : (account?.instrument ?? defaultInstrument);

        if (!isDefined(instrument)) {
            return [];
        }

        const side = isDestination ? t`Receiving` : t`Sending`;
        const label = fields.length > 1 && !isDefined(thirdAccountId) ? t`Fee · ${side}` : t`Fee`;

        const onPress = () => {
            const accountId = thirdAccountId ?? getValues(isDestination ? 'toAccountId' : 'fromAccountId') ?? 0;

            openFee({ accountId, entry, currencySymbol: instrument.symbol, variant }, result => {
                const current = getValues('entries');
                const isUnchanged = current.at(index)?.accountId === entry?.accountId && current.at(index)?.amount === entry?.amount;

                if (isDefined(result) && isUnchanged) {
                    const principalType = isDestination ? TransactionEntryTypeEnum.DEBIT : TransactionEntryTypeEnum.CREDIT;
                    const originalId = entry?.accountId ?? current.find(item => item.type === principalType)?.accountId ?? accountId;

                    setValue('entries', replaceTransferFee(current, index, originalId, result), {
                        shouldDirty: true,
                        shouldValidate: false
                    });
                }
            });
        };

        return { index, label, amount: entry?.amount ?? 0, currencySymbol: instrument.symbol, instrumentType: instrument.type, onPress };
    });
};
