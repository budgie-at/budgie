import {
    TransactionCreateInputSchema,
    TransactionEntryTypeEnum,
    TransferTransactionCreateInputSchema,
    convertFromMicroUnits
} from '@budgie/contracts';
import { useLingui } from '@lingui/react/macro';
import { FormProvider } from 'react-hook-form';

import { isDefined } from '@rnw-community/shared';

import { useOpenModal } from '../../../@generic/hook/use-open-modal/use-open-modal.hook';
import { goBackOrReplace } from '../../../@generic/utils/go-back-or-replace.util';
import { useEmbeddingGenerator } from '../../../ai/hook/use-embedding-generator.hook';
import { useTransactionFeeFormActions } from '../../hook/use-transaction-fee-form-actions.hook';
import { useTransferTransactionActions } from '../../hook/use-transfer-transaction-actions.hook';
import { useUpdateTransactionForm } from '../../hook/use-update-transaction-form.hook';
import { convertTransactionToInput } from '../../utils/convert-transaction-to-input.util';
import { isOneSidedTransfer } from '../../utils/is-one-sided-transfer.util';
import { TransactionFormScreen } from '../transaction-form-screen/transaction-form-screen';
import { TransferQuickForm } from '../transfer-quick-form/transfer-quick-form';
import { UpdateTransactionActionsMenu } from '../update-transaction-actions-menu/update-transaction-actions-menu';

import type { UpdateTransactionFormPropsInterface } from '../../interface/update-transaction-form-props.interface';

export const UpdateTransferTransaction = ({ transaction, openFeeOnMount }: UpdateTransactionFormPropsInterface) => {
    const { t } = useLingui();
    const { markForEmbedding } = useEmbeddingGenerator();
    const { formRef, handleFeePress } = useTransactionFeeFormActions(openFeeOnMount);
    const openConsolidationSource = useOpenModal('/consolidation-source');

    const initialDestinationAmount = convertFromMicroUnits(
        transaction.entries.find(entry => entry.type === TransactionEntryTypeEnum.DEBIT)?.amount ?? 0
    );
    const isConsolidated = isDefined(transaction.consolidationType);

    const transactionInput = convertTransactionToInput(transaction);

    const { form, handleSubmit, handleDelete } = useUpdateTransactionForm({
        transaction: transactionInput,
        persistedTitle: transactionInput.title,
        schema: isOneSidedTransfer(transaction) ? TransactionCreateInputSchema : TransferTransactionCreateInputSchema,
        id: transaction.id,
        onAfterSubmit: () => void markForEmbedding(transaction.id)
    });

    const actionsMenuProps = useTransferTransactionActions(transaction, handleFeePress);
    const handleGoBack = () => void goBackOrReplace('/');

    return (
        <FormProvider {...form}>
            <TransactionFormScreen
                title={t`Edit Transfer`}
                onGoBack={handleGoBack}
                right={<UpdateTransactionActionsMenu {...actionsMenuProps} onDelete={handleDelete} />}
            >
                <TransferQuickForm
                    ref={formRef}
                    variant="default"
                    initialDestinationAmount={initialDestinationAmount}
                    storedEntries={transaction.entries}
                    onSubmit={handleSubmit}
                    isNewTransaction={false}
                    {...(isConsolidated && { onConsolidationPress: () => void openConsolidationSource({ transactionId: transaction.id }) })}
                />
            </TransactionFormScreen>
        </FormProvider>
    );
};
