import { PRECISION } from '@budgie/contracts';

import { isDefined } from '@rnw-community/shared';

import type { ConvertedAmountInterface } from '../interface/converted-amount.interface';
import type { TransactionWithRelationsEntityInterface } from '@budgie/contracts';

const minorUnit = PRECISION / 100;

export const getTransferFeeBaseAmount = (
    entry: TransactionWithRelationsEntityInterface['entries'][number],
    defaultInstrumentId: number,
    converted: ConvertedAmountInterface | null
): number => {
    const ownAmount = entry.account.instrument.id === defaultInstrumentId ? entry.amount : (converted?.amount ?? 0);
    const amount = entry.baseInstrumentId === defaultInstrumentId && isDefined(entry.baseAmount) ? entry.baseAmount : ownAmount;

    return Math.round(amount / minorUnit) * minorUnit;
};
