import { useRef, useState } from 'react';

import { isDefined } from '@rnw-community/shared';

import { applyAmountEdit } from '../../utils/apply-amount-edit/apply-amount-edit.util';
import { formatEditableAmount } from '../../utils/format-editable-amount/format-editable-amount.util';
import { groupAmountText } from '../../utils/group-amount-text/group-amount-text.util';

import type { AmountInputPropsInterface } from '../../interface/amount-input-props.interface';
import type { UseAmountInputOptionsInterface } from '../../interface/use-amount-input-options.interface';
import type { BlurEvent, FocusEvent, TextInputProps } from 'react-native';

export const useAmountInput = (options: UseAmountInputOptionsInterface): AmountInputPropsInterface => {
    const {
        value,
        format,
        onChangeValue,
        commitOnBlur = false,
        groupWhileEditing = false,
        selectTextOnFocus = false,
        submitBehavior = 'submit',
        onFocus,
        onBlur
    } = options;

    const [editableText, setEditableText] = useState<string | null>(null);
    const [selection, setSelection] = useState<TextInputProps['selection'] | null>(null);
    const pendingValueRef = useRef(value);

    const displayGroupingSeparator = groupWhileEditing ? format.groupingSeparator : '';

    const handleChangeText = (text: string) => {
        const editedAmount = applyAmountEdit(editableText ?? '', text, format, displayGroupingSeparator);
        const nextText = editedAmount?.text ?? '';
        const nextValue = editedAmount?.value ?? 0;
        const isCaretInside = groupWhileEditing && isDefined(editedAmount) && editedAmount.caret < nextText.length;

        setSelection(isCaretInside ? { start: editedAmount.caret, end: editedAmount.caret } : null);
        setEditableText(nextText);
        pendingValueRef.current = nextValue;

        if (!commitOnBlur) {
            onChangeValue(nextValue);
        }
    };

    const handleFocus = (event: FocusEvent) => {
        const text = groupAmountText(
            formatEditableAmount(value, format.decimalSeparator, format.decimalPlaces),
            format.decimalSeparator,
            displayGroupingSeparator
        );

        onFocus?.(event);
        setEditableText(text);
        setSelection({ start: selectTextOnFocus ? 0 : text.length, end: text.length });
        pendingValueRef.current = value;
    };

    const handleBlur = (event: BlurEvent) => {
        onBlur?.(event);
        setEditableText(null);
        setSelection(null);

        if (commitOnBlur) {
            onChangeValue(pendingValueRef.current);
        }
    };

    const unfocusedText = value === 0 ? '' : format.format(value);

    return {
        value: editableText ?? unfocusedText,
        onChangeText: handleChangeText,
        onFocus: handleFocus,
        onBlur: handleBlur,
        keyboardType: 'decimal-pad',
        submitBehavior,
        selectTextOnFocus,
        ...(isDefined(selection) && { selection })
    };
};
