import { UserIconNameEnum, convertFromMicroUnits } from '@budgie/contracts';
import { useLingui } from '@lingui/react/macro';

import { isDefined } from '@rnw-community/shared';

import { useProtectedAmountLabel } from '../../../@generic/hook/use-protected-amount-label.hook';
import { isViewOnlyRow } from '../../../@generic/utils/is-view-only-row.util';
import { TransactionInfoRow } from '../transaction-info-row/transaction-info-row';

import type { TransactionEntryWithRelationsEntityInterface } from '@budgie/contracts';

interface Props {
    readonly entry: TransactionEntryWithRelationsEntityInterface;
    readonly testID: string;
}

export const TransactionInfoSplitEntryRow = ({ entry, testID }: Props) => {
    const { t } = useLingui();
    const formatDigits = useProtectedAmountLabel();
    const { category } = entry;
    const icon = isDefined(category) ? category.icon : UserIconNameEnum.CircleDashed;
    const title = isDefined(category) ? category.title : t`Uncategorized`;
    const valueClassName = isDefined(category) || isViewOnlyRow(entry) ? '' : 'text-attention-foreground';

    return (
        <TransactionInfoRow
            icon={icon}
            value={title}
            valueClassName={valueClassName}
            trailing={formatDigits(convertFromMicroUnits(entry.amount), entry.account.instrument.symbol)}
            testID={testID}
        />
    );
};
