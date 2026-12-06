import { useReducer, useRef, useState } from 'react';

import { isDefined } from '@rnw-community/shared';

import { AmountSelectionSourceEnum } from '../../enum/amount-selection-source.enum';
import { applyAmountEdit } from '../../utils/apply-amount-edit/apply-amount-edit.util';
import { formatEditableAmount } from '../../utils/format-editable-amount/format-editable-amount.util';
import { groupAmountText } from '../../utils/group-amount-text/group-amount-text.util';
import { reduceAmountSelection } from '../../utils/reduce-amount-selection/reduce-amount-selection.util';
import { removeSelectedText } from '../../utils/remove-selected-text/remove-selected-text.util';

import type { AmountInputPropsInterface } from '../../interface/amount-input-props.interface';
import type { UseAmountInputOptionsInterface } from '../../interface/use-amount-input-options.interface';
import type { BlurEvent, FocusEvent, TextInputSelectionChangeEvent } from 'react-native';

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
        onBlur,
        onSelectionChange
    } = options;

    const [editableText, setEditableText] = useState<string | null>(null);
    const [{ controlledSelection }, dispatchSelection] = useReducer(reduceAmountSelection, {
        controlledSelection: null,
        rawCaret: null
    });
    const latestSelectionRef = useRef({ start: 0, end: 0 });
    const pendingValueRef = useRef(value);

    const displayGroupingSeparator = groupWhileEditing ? format.groupingSeparator : '';

    const handleChangeText = (text: string) => {
        const editedAmount = applyAmountEdit(
            removeSelectedText(editableText ?? '', latestSelectionRef.current),
            text,
            format,
            displayGroupingSeparator
        );
        const nextText = editedAmount?.text ?? '';
        const nextValue = editedAmount?.value ?? 0;
        const caret = editedAmount?.caret ?? 0;
        const rawCaret = text.length - ((editableText ?? '').length - latestSelectionRef.current.end);

        latestSelectionRef.current = { start: caret, end: caret };
        dispatchSelection({ source: AmountSelectionSourceEnum.FORMATTER, selection: { start: caret, end: caret }, rawCaret });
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
        const focusSelection = { start: selectTextOnFocus ? 0 : text.length, end: text.length };

        latestSelectionRef.current = focusSelection;
        dispatchSelection({ source: AmountSelectionSourceEnum.FORMATTER, selection: focusSelection, rawCaret: null });
        pendingValueRef.current = value;
    };

    const handleSelectionChange = (event: TextInputSelectionChangeEvent) => {
        onSelectionChange?.(event);
        latestSelectionRef.current = event.nativeEvent.selection;
        dispatchSelection({ source: AmountSelectionSourceEnum.NATIVE, selection: event.nativeEvent.selection });
    };

    const handleBlur = (event: BlurEvent) => {
        onBlur?.(event);
        setEditableText(null);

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
        onSelectionChange: handleSelectionChange,
        keyboardType: 'decimal-pad',
        submitBehavior,
        selectTextOnFocus,
        ...(isDefined(editableText) && isDefined(controlledSelection) && { selection: controlledSelection })
    };
};
