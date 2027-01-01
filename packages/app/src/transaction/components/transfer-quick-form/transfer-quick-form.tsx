import { TransactionCreateInputInterface, TransactionEntryTypeEnum, TransactionTypeEnum } from '@budgie/contracts';
import { getTransactionFeeEntries } from '@budgie/ledger';
import { useAtomValue } from '@effect/atom-react/Hooks';
import { useLingui } from '@lingui/react/macro';
import { Ref, useEffect, useEffectEvent, useImperativeHandle, useRef, useState } from 'react';
import { useFormContext, useFormState, useWatch } from 'react-hook-form';
import { View } from 'react-native';

import { isPositiveNumber } from '@rnw-community/shared';

import { ColorPaletteVariant } from '../../../@generic/type/color-palette-variant.type';
import { defaultInstrumentAtom } from '../../../settings/constants/settings-atoms.constant';
import { useCurrencyConversion } from '../../hook/use-currency-conversion.hook';
import { useKeypadInput } from '../../hook/use-keypad-input.hook';
import { useQuickFormFee } from '../../hook/use-quick-form-fee.hook';
import { useQuickFormModals } from '../../hook/use-quick-form-modals.hook';
import { useQuickFormValidation } from '../../hook/use-quick-form-validation.hook';
import { useStoredTransferSides } from '../../hook/use-stored-transfer-sides.hook';
import { useTransactionKeypadEditing } from '../../hook/use-transaction-keypad-editing.hook';
import { useTransferAccounts } from '../../hook/use-transfer-accounts.hook';
import { applyTransferDestinationAmount } from '../../utils/apply-transfer-destination-amount.util';
import { buildTransferFormEntries } from '../../utils/build-transfer-form-entries.util';
import { computeTransferDisplay } from '../../utils/compute-transfer-display.util';
import { formatKeypadAmount } from '../../utils/format-keypad-amount.util';
import { ConversionRow } from '../conversion-row/conversion-row';
import { CreateTransferSecondaryLine } from '../create-transfer-secondary-line/create-transfer-secondary-line';
import { QuickFormLayout } from '../quick-form-layout/quick-form-layout';
import { SimpleQuickFormSelector } from '../simple-quick-form/simple-quick-form.selector';
import { TransactionAmountDisplay, TransactionAmountDisplayRef } from '../transaction-amount-display/transaction-amount-display';
import { TransactionFeeFieldIcon } from '../transaction-fee-field-icon/transaction-fee-field-icon';
import { TransactionFormActions } from '../transaction-form-actions/transaction-form-actions';
import { TransactionKeypad } from '../transaction-keypad/transaction-keypad';
import {
    TransactionTransferAccountsRow,
    TransactionTransferAccountsRowRef
} from '../transaction-transfer-accounts-row/transaction-transfer-accounts-row';
import { TransferFormSummary } from '../transfer-form-summary/transfer-form-summary';
import { TransferQuickFormFields } from '../transfer-quick-form-fields/transfer-quick-form-fields';

import type { SimpleQuickFormRefInterface } from '../../interface/simple-quick-form-ref.interface';

interface Props {
    readonly ref?: Ref<SimpleQuickFormRefInterface>;
    readonly variant: ColorPaletteVariant;
    readonly initialDestinationAmount?: number;
    readonly isSubmitting?: boolean;
    readonly isNewTransaction?: boolean;
    readonly onSubmit: () => void;
    readonly onConsolidationPress?: () => void;
}

// eslint-disable-next-line max-lines-per-function, max-statements -- Transfer form orchestrates multiple hooks and display computations
export const TransferQuickForm = ({ ref, ...props }: Props) => {
    const { variant, isNewTransaction = true, initialDestinationAmount } = props;
    const { t } = useLingui();
    const defaultInstrument = useAtomValue(defaultInstrumentAtom);
    const { control, setValue, getValues } = useFormContext<TransactionCreateInputInterface>();
    const { isDirty } = useFormState({ control });
    const { validateAndShake } = useQuickFormValidation();
    const { handleDatePress } = useQuickFormModals();
    const { fromAccountId, toAccountId, fromAccount, toAccount } = useTransferAccounts();
    const { isOneSided, isIncomingHalf } = useStoredTransferSides();
    const feeAccount = isIncomingHalf ? toAccount : fromAccount;
    const { isEditingAmount, toggleKeypad, startEditingAmount, dismissKeypad, amountAccessibilityHint } =
        useTransactionKeypadEditing(isNewTransaction);

    const [isEditingDestination, setIsEditingDestination] = useState(false);
    const fromInstrumentId = fromAccount?.instrumentId ?? 0;
    const toInstrumentId = toAccount?.instrumentId ?? 0;
    const entries = useWatch({ control, name: 'entries' });

    const handleSourceAmountChange = (value: number) => {
        setValue('amount', value, { shouldDirty: true });
    };

    const feeInstrumentType = feeAccount?.instrument.type ?? defaultInstrument.type;

    const sourceKeypad = useKeypadInput({
        initialValue: getValues('amount'),
        onChange: handleSourceAmountChange
    });

    const destinationKeypad = useKeypadInput({
        initialValue: initialDestinationAmount ?? 0
    });

    const conversion = useCurrencyConversion(fromInstrumentId, toInstrumentId, sourceKeypad.numericValue);
    const activeKeypad = isEditingDestination ? destinationKeypad : sourceKeypad;
    const isConfirmDisabled = [
        props.isSubmitting,
        ![isNewTransaction, isDirty, isEditingDestination].some(Boolean),
        !isEditingDestination && ![!conversion.isPending, isPositiveNumber(conversion.destinationAmount)].every(Boolean),
        ![sourceKeypad.numericValue, activeKeypad.numericValue].every(isPositiveNumber)
    ].some(Boolean);

    const hasInitializedRef = useRef(false);

    useEffect(() => {
        const isCrossCurrency = fromInstrumentId !== toInstrumentId && fromInstrumentId > 0 && toInstrumentId > 0;

        if (!isCrossCurrency) {
            conversion.reset();
            hasInitializedRef.current = [fromInstrumentId, toInstrumentId].every(isPositiveNumber);

            return;
        }

        const hasStoredDestination = isPositiveNumber(initialDestinationAmount);

        if (hasStoredDestination && !hasInitializedRef.current) {
            conversion.setManualDestinationAmount(sourceKeypad.numericValue, initialDestinationAmount);
            hasInitializedRef.current = true;

            return;
        }

        conversion.convert(sourceKeypad.numericValue, fromInstrumentId, toInstrumentId);
        hasInitializedRef.current = true;
        // oxlint-disable-next-line react/exhaustive-deps -- conversion methods are stable, only trigger on value/instrument changes
    }, [sourceKeypad.numericValue, fromInstrumentId, toInstrumentId]);

    const amountDisplayRef = useRef<TransactionAmountDisplayRef>(null);
    const transferAccountsRef = useRef<TransactionTransferAccountsRowRef>(null);

    const fromCode = fromAccount?.instrument.code ?? '';
    const toCode = toAccount?.instrument.code ?? '';
    const feeCurrencySymbol = feeAccount?.instrument.symbol ?? defaultInstrument.symbol;

    const { feeAmount, handleFeePress } = useQuickFormFee({
        accountFieldName: isIncomingHalf ? 'toAccountId' : 'fromAccountId',
        currencySymbol: feeCurrencySymbol,
        entries,
        transactionType: TransactionTypeEnum.TRANSFER,
        variant
    });

    const display = computeTransferDisplay({
        isEditingDestination,
        sourceDisplayValue: sourceKeypad.displayValue,
        sourceNumericValue: sourceKeypad.numericValue,
        destinationDisplayValue: destinationKeypad.displayValue,
        fromAccount: fromAccount ?? feeAccount,
        toAccount,
        defaultSymbol: defaultInstrument.symbol,
        conversion,
        sendingLabel: t`Sending ${fromCode}`,
        receivingLabel: t`Receiving ${toCode}`
    });

    const displayAmount = isEditingAmount ? display.displayAmount : formatKeypadAmount(display.displayAmount, '.', '', 2);

    const finishDestinationEditing = () => {
        const destinationAmount = destinationKeypad.numericValue;

        if (isPositiveNumber(destinationAmount)) {
            conversion.setManualDestinationAmount(sourceKeypad.numericValue, destinationAmount);
            setValue('entries', applyTransferDestinationAmount(getValues('entries'), destinationAmount), { shouldDirty: true });
        }

        setIsEditingDestination(false);
    };

    const handleDismissKeypad = () => {
        if (isEditingDestination) {
            finishDestinationEditing();
        }

        dismissKeypad();
    };
    const handleKeypadCollapsed = useEffectEvent(() => {
        if (isEditingDestination) {
            finishDestinationEditing();
        }
    });

    useEffect(() => {
        if (!isEditingAmount) {
            handleKeypadCollapsed();
        }
    }, [isEditingAmount]);

    const handleAmountPress = () => {
        if (isEditingAmount && isEditingDestination) {
            finishDestinationEditing();
        }
        toggleKeypad();
    };

    const handleConversionRowPress = () => {
        startEditingAmount();
        if (isEditingDestination) {
            finishDestinationEditing();
        } else {
            destinationKeypad.setFromNumeric(conversion.destinationAmount);
            setIsEditingDestination(true);
        }
    };

    useImperativeHandle(ref, () => ({ openFee: handleFeePress }));
    const confirmLabel = isEditingDestination ? t`Done` : t`Save`;

    const handleConfirm = () => {
        if (isEditingDestination) {
            finishDestinationEditing();

            return;
        }

        const amount = getValues('amount');
        const from = fromAccountId ?? 0;
        const to = toAccountId ?? 0;

        const isValid = validateAndShake([
            { isValid: amount > 0, field: 'amount', message: t`Enter an amount`, shake: () => amountDisplayRef.current?.shake() },
            {
                isValid: isOneSided || from > 0,
                field: 'fromAccountId',
                message: t`Choose both accounts`,
                shake: () => transferAccountsRef.current?.shakeFrom()
            },
            {
                isValid: isOneSided || to > 0,
                field: 'toAccountId',
                message: t`Choose both accounts`,
                shake: () => transferAccountsRef.current?.shakeTo()
            }
        ]);

        if (!isValid) {
            return;
        }

        if ([from, to].every(isPositiveNumber)) {
            setValue('exchangeRate', conversion.exchangeRate);
        }

        const transferEntries = buildTransferFormEntries(
            isOneSided ? getValues('entries') : [],
            { fromAccountId: from, toAccountId: to, amount },
            conversion.destinationAmount
        );
        const feeEntries = getTransactionFeeEntries(getValues('entries')).map(entry => ({
            ...entry,
            accountId: isIncomingHalf ? to : from,
            type: TransactionEntryTypeEnum.FEE
        }));

        setValue('entries', [...transferEntries, ...feeEntries], { shouldValidate: false });

        props.onSubmit();
    };

    const keypad = isEditingAmount ? <TransactionKeypad keypad={activeKeypad.handlers} /> : null;

    const secondaryLabel = isEditingDestination ? t`Receiving · ${toCode}` : null;
    const context = isNewTransaction ? (
        <CreateTransferSecondaryLine label={secondaryLabel} />
    ) : (
        <TransferFormSummary currencyLabel={secondaryLabel} onCurrencyPress={handleConversionRowPress} />
    );

    return (
        <QuickFormLayout
            onDismissKeypad={handleDismissKeypad}
            amount={
                <TransactionAmountDisplay
                    ref={amountDisplayRef}
                    amount={displayAmount}
                    currencySymbol={display.displaySymbol}
                    variant="primary"
                    onPress={handleAmountPress}
                    isEditing={isEditingAmount}
                    accessibilityHint={amountAccessibilityHint}
                    testID={SimpleQuickFormSelector.AmountInput}
                />
            }
            context={context}
            keypad={keypad}
            actions={
                <TransactionFormActions
                    label={confirmLabel}
                    isDisabled={isConfirmDisabled}
                    onConfirm={handleConfirm}
                    testID={SimpleQuickFormSelector.SubmitButton}
                />
            }
        >
            <View className="gap-[12px]">
                <TransactionTransferAccountsRow ref={transferAccountsRef}>
                    {conversion.isCrossCurrency ? (
                        <ConversionRow
                            label={display.conversionRowProps.label}
                            destinationAmount={display.conversionRowProps.destinationAmount}
                            destinationSymbol={display.conversionRowProps.destinationSymbol}
                            rate={display.conversionRowProps}
                            isManualRate={conversion.isManualRate}
                            onPress={handleConversionRowPress}
                        />
                    ) : null}
                </TransactionTransferAccountsRow>
                <TransferQuickFormFields onDatePress={handleDatePress} onConsolidationPress={props.onConsolidationPress}>
                    <TransactionFeeFieldIcon
                        amount={feeAmount}
                        currencySymbol={feeCurrencySymbol}
                        instrumentType={feeInstrumentType}
                        onPress={handleFeePress}
                    />
                </TransferQuickFormFields>
            </View>
        </QuickFormLayout>
    );
};
