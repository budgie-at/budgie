import { UserIconNameEnum } from '@budgie/contracts';
import { getTransactionFeeEntries } from '@budgie/ledger';
import { useLingui } from '@lingui/react/macro';

import { isDefined, isNotEmptyArray } from '@rnw-community/shared';

import { useRunWhenFocused } from '../../@generic/hook/use-run-when-focused.hook';
import { dismissAllOrReplace } from '../../@generic/utils/dismiss-all-or-replace.util';
import { TransactionActionsMenuSelector } from '../components/transaction-actions-menu/transaction-actions-menu.selector';

import { useRevertConsolidation } from './use-revert-consolidation.hook';

import type { TransactionWithRelationsEntityInterface } from '@budgie/contracts';
import type { EmptyFn } from '@rnw-community/shared';

export const useTransferTransactionActions = (transaction: TransactionWithRelationsEntityInterface, onFeePress: EmptyFn) => {
    const { t } = useLingui();
    const runWhenFocused = useRunWhenFocused();
    const isConsolidated = isDefined(transaction.consolidationType);
    const handleRevert = useRevertConsolidation(transaction.id, () => void runWhenFocused(() => void dismissAllOrReplace('/')));

    const items = [
        {
            key: 'fee',
            icon: UserIconNameEnum.ReceiptText,
            label: isNotEmptyArray(getTransactionFeeEntries(transaction.entries)) ? t`Edit fee` : t`Add fee`,
            testID: TransactionActionsMenuSelector.FeeButton,
            isPrimary: false,
            onPress: onFeePress
        }
    ];

    return { transaction, items, ...(isConsolidated && { onRevert: handleRevert }) };
};
