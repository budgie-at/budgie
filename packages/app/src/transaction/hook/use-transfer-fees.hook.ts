import { TransactionEntryTypeEnum } from '@budgie/contracts';
import { useLingui } from '@lingui/react/macro';
import { useFormContext } from 'react-hook-form';

import { isDefined, isNotEmptyArray } from '@rnw-community/shared';

import { useOpenModal } from '../../@generic/hook/use-open-modal/use-open-modal.hook';
import { getTransferFeeFields } from '../utils/get-transfer-fee-fields.util';
import { replaceTransferFee } from '../utils/replace-transfer-fee.util';

import type { ColorPaletteVariant } from '../../@generic/type/color-palette-variant.type';
import type { useTransferAccounts } from './use-transfer-accounts.hook';
import type { InstrumentEntityInterface, TransactionCreateInputInterface, TransactionEntryCreateInputInterface } from '@budgie/contracts';

interface UseTransferFeesConfig {
    readonly accounts: ReturnType<typeof useTransferAccounts>;
    readonly isIncoming: boolean;
    readonly entries: readonly TransactionEntryCreateInputInterface[];
    readonly defaultInstrument: Pick<InstrumentEntityInterface, 'symbol' | 'type'>;
    readonly variant: ColorPaletteVariant;
}

export const useTransferFees = ({ accounts, isIncoming, entries, defaultInstrument, variant }: UseTransferFeesConfig) => {
    const { t } = useLingui();
    const { getValues, setValue } = useFormContext<TransactionCreateInputInterface>();
    const openFee = useOpenModal('/transaction-fee');
    const fees = getTransferFeeFields(entries);
    const fields = isNotEmptyArray(fees) ? fees : [{ entry: null, index: entries.length, isDestination: isIncoming }];

    fields.sort((left, right) => Number(left.isDestination) - Number(right.isDestination));

    return fields.map(({ entry, index, isDestination }) => {
        const account = isDestination ? accounts.toAccount : accounts.fromAccount;
        const instrument = account?.instrument ?? defaultInstrument;
        const side = isDestination ? t`Receiving` : t`Sending`;
        const label = fields.length > 1 ? t`Fee · ${side}` : t`Fee`;

        const onPress = () => {
            const accountId = getValues(isDestination ? 'toAccountId' : 'fromAccountId') ?? 0;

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
