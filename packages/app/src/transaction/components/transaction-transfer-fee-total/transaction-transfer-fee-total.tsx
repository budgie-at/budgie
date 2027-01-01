import { convertFromMicroUnits } from '@budgie/contracts';
import { useAtomValue } from '@effect/atom-react/Hooks';

import { MoneyText } from '../../../@generic/component/money-text/money-text';
import { MoneyTextVariantEnum } from '../../../@generic/enum/money-text-variant.enum';
import { defaultInstrumentAtom } from '../../../settings/constants/settings-atoms.constant';
import { useConvertedAmount } from '../../hook/use-converted-amount.hook';
import { getTransferFeeBaseAmount } from '../../utils/get-transfer-fee-base-amount.util';

import type { TransactionWithRelationsEntityInterface } from '@budgie/contracts';

interface Props {
    readonly entries: TransactionWithRelationsEntityInterface['entries'];
    readonly testID: string;
}

export const TransactionTransferFeeTotal = ({ entries, testID }: Props) => {
    const instrument = useAtomValue(defaultInstrumentAtom);
    const [first, second] = entries;
    const firstConverted = useConvertedAmount(first.account.instrument.id, instrument.id, first.amount);
    const secondConverted = useConvertedAmount(second.account.instrument.id, instrument.id, second.amount);
    const total =
        getTransferFeeBaseAmount(first, instrument.id, firstConverted) + getTransferFeeBaseAmount(second, instrument.id, secondConverted);

    return (
        <MoneyText
            amount={convertFromMicroUnits(total)}
            instrumentSymbol={instrument.symbol}
            variant={MoneyTextVariantEnum.ROW}
            tone="primary"
            testID={testID}
        />
    );
};
