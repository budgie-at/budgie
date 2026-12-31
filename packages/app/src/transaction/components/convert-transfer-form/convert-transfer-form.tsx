import { useLingui } from '@lingui/react/macro';

import { isDefined, isPositiveNumber } from '@rnw-community/shared';

import { EntityFormSubmitButton } from '../../../@generic/component/entity-form-submit-button/entity-form-submit-button';
import { GroupedListSection } from '../../../@generic/component/grouped-list-section/grouped-list-section';
import { LoadingContent } from '../../../@generic/component/loading-content/loading-content';
import { ScrollableSheetCard } from '../../../@generic/component/scrollable-sheet-card/scrollable-sheet-card';
import { SheetTitleRow } from '../../../@generic/component/sheet-title-row/sheet-title-row';
import { MORPHING_SHEET_DESTINATION_HEIGHT_RATIO } from '../../../@generic/constant/morphing-sheet-height-ratio.constant';
import { useMorphingSheetDismiss } from '../../../@generic/context/morphing-sheet.context';
import { TRANSFER_ACCOUNT_FIELDS } from '../../constant/transfer-account-fields.constant';
import { TransactionKeypadContext } from '../../context/transaction-keypad.context';
import { useConvertTransferForm } from '../../hook/use-convert-transfer-form.hook';
import { ConversionRow } from '../conversion-row/conversion-row';
import { ConvertTransferAccounts } from '../convert-transfer-accounts/convert-transfer-accounts';
import { ConvertTransferFee } from '../convert-transfer-fee/convert-transfer-fee';
import { ConvertTransferSummary } from '../convert-transfer-summary/convert-transfer-summary';
import { QuickFormFieldError } from '../quick-form-field-error/quick-form-field-error';
import { SimpleQuickFormSelector } from '../simple-quick-form/simple-quick-form.selector';
import { TransactionAmountDisplay } from '../transaction-amount-display/transaction-amount-display';
import { TransactionKeypad } from '../transaction-keypad/transaction-keypad';

interface Props {
    readonly isSubmitting: boolean;
    readonly onSubmit: (onConverted: () => void) => void;
    readonly onAccountPress: () => void;
    readonly onFeePress: () => void;
}

export const ConvertTransferForm = ({ isSubmitting, onSubmit, onAccountPress, onFeePress }: Props) => {
    const { t } = useLingui();
    const dismiss = useMorphingSheetDismiss();

    const handleSubmit = () => {
        onSubmit(dismiss);
    };

    const form = useConvertTransferForm(handleSubmit);
    const confirmLabel = form.isEditing ? t`Done` : t`Convert to Transfer`;
    const isReady = isPositiveNumber(form.isEditing ? form.keypad.numericValue : form.conversion.destinationAmount);
    const isDisabled = !isReady || form.conversion.isPending || !isDefined(form.originalAccount);
    const displayExchangeRate = isPositiveNumber(form.conversion.exchangeRate) ? 1 / form.conversion.exchangeRate : 0;
    const rate = {
        sourceCode: form.originalAccount?.instrument.code ?? '',
        destinationCode: form.counterAccount?.instrument.code ?? '',
        exchangeRate: displayExchangeRate
    };
    const keypad = form.isEditing ? <TransactionKeypad keypad={form.keypad.handlers} /> : null;
    const amount = form.isEditing ? (
        <TransactionAmountDisplay
            amount={form.keypad.displayValue}
            currencySymbol={form.counterAccount?.instrument.symbol ?? ''}
            variant="primary"
            isEditing
        />
    ) : (
        <ConvertTransferSummary />
    );

    const keypadContext = { dismiss: form.handleConfirm, isExpanded: form.isEditing };

    return (
        <TransactionKeypadContext value={keypadContext}>
            <ScrollableSheetCard
                header={<SheetTitleRow title={t`Convert to Transfer`} closeLabel={t`Cancel`} disabled={isSubmitting} />}
                ratio={MORPHING_SHEET_DESTINATION_HEIGHT_RATIO}
                contentClassName="px-3xl"
                footer={
                    <>
                        {keypad}
                        <EntityFormSubmitButton
                            label={confirmLabel}
                            isReady={isReady}
                            isDisabled={isDisabled}
                            isLoading={isSubmitting}
                            onPress={form.handleConfirm}
                            testID={SimpleQuickFormSelector.SubmitButton}
                        />
                    </>
                }
            >
                {amount}
                <GroupedListSection footer={<QuickFormFieldError fields={TRANSFER_ACCOUNT_FIELDS} />}>
                    <ConvertTransferAccounts onPress={onAccountPress} />
                    {form.conversion.isCrossCurrency ? (
                        <LoadingContent isLoading={form.conversion.isPending}>
                            <ConversionRow
                                label={form.conversionLabel}
                                destinationAmount={form.conversion.destinationAmount}
                                destinationSymbol={form.counterAccount?.instrument.symbol ?? ''}
                                destinationInstrumentType={form.counterAccount?.instrument.type}
                                rate={rate}
                                isManualRate={form.conversion.isManualRate}
                                onPress={form.handleEdit}
                            />
                        </LoadingContent>
                    ) : null}
                    <ConvertTransferFee onPress={onFeePress} />
                </GroupedListSection>
            </ScrollableSheetCard>
        </TransactionKeypadContext>
    );
};
