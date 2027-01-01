import { isDefined } from '@rnw-community/shared';

import { useStoredTransferSides } from '../../hook/use-stored-transfer-sides.hook';
import { TransactionCategoryFieldIcon } from '../transaction-category-field-icon/transaction-category-field-icon';
import { TransactionDateFieldIcon } from '../transaction-date-field-icon/transaction-date-field-icon';
import { TransactionDateTagsRow } from '../transaction-date-tags-row/transaction-date-tags-row';
import { TransactionFieldIcons } from '../transaction-field-icons/transaction-field-icons';
import { TransactionNoteFieldIcon } from '../transaction-note-field-icon/transaction-note-field-icon';
import { TransactionSourcesFieldIcon } from '../transaction-sources-field-icon/transaction-sources-field-icon';

import type { ReactNode } from 'react';

interface Props {
    readonly onDatePress: () => void;
    readonly onConsolidationPress?: () => void;
    readonly children: ReactNode;
}

export const TransferQuickFormFields = ({ onDatePress, onConsolidationPress, children }: Props) => {
    const { isOneSided } = useStoredTransferSides();

    return (
        <TransactionFieldIcons>
            {isOneSided ? <TransactionCategoryFieldIcon variant="default" isSplitActive={false} /> : null}
            {isOneSided ? <TransactionDateTagsRow onDatePress={onDatePress} /> : <TransactionDateFieldIcon onPress={onDatePress} />}

            {children}
            <TransactionNoteFieldIcon />
            {isDefined(onConsolidationPress) ? <TransactionSourcesFieldIcon onPress={onConsolidationPress} /> : null}
        </TransactionFieldIcons>
    );
};
