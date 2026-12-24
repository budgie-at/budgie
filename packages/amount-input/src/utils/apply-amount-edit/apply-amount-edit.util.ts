import { isDefined } from '@rnw-community/shared';

import { groupAmountText } from '../group-amount-text/group-amount-text.util';
import { parseAmountText } from '../parse-amount-text/parse-amount-text.util';

import type { AmountFormatInterface } from '../../interface/amount-format.interface';
import type { EditedAmountTextInterface } from '../../interface/edited-amount-text.interface';

const DECIMAL_MARKS = new Set(['.', ',']);

const isDigit = (char: string): boolean => char >= '0' && char <= '9';

const getCommonPrefixLength = (left: string, right: string): number => {
    const maxLength = Math.min(left.length, right.length);
    const mismatchIndex = Array.from({ length: maxLength }, (_, index) => index).findIndex(index => left[index] !== right[index]);

    return mismatchIndex === -1 ? maxLength : mismatchIndex;
};

const getCommonSuffixLength = (left: string, right: string, prefixLength: number): number => {
    const maxLength = Math.min(left.length, right.length) - prefixLength;
    const mismatchOffset = Array.from({ length: maxLength }, (_, offset) => offset).findIndex(
        offset => left[left.length - 1 - offset] !== right[right.length - 1 - offset]
    );

    return mismatchOffset === -1 ? maxLength : mismatchOffset;
};

const removeDeletedGroupingSeparator = (previousText: string, nextText: string, groupingSeparator: string): string => {
    const prefixLength = getCommonPrefixLength(previousText, nextText);
    const isSeparatorDeletion =
        nextText.length === previousText.length - 1 &&
        previousText[prefixLength] === groupingSeparator &&
        previousText.slice(prefixLength + 1) === nextText.slice(prefixLength);
    const digitIndex = Array.from(nextText.slice(0, prefixLength)).reduce(
        (lastIndex, char, index) => (isDigit(char) ? index : lastIndex),
        -1
    );

    return isSeparatorDeletion && digitIndex !== -1 ? `${nextText.slice(0, digitIndex)}${nextText.slice(digitIndex + 1)}` : nextText;
};

const normalizeKeypadDecimal = (previousText: string, nextText: string, format: Omit<AmountFormatInterface, 'format'>): string => {
    const prefixLength = getCommonPrefixLength(previousText, nextText);
    const suffixLength = getCommonSuffixLength(previousText, nextText, prefixLength);
    const isKeypadDecimalInsertion =
        format.keypadDecimalSeparator !== format.decimalSeparator &&
        previousText.length === prefixLength + suffixLength &&
        nextText.slice(prefixLength, nextText.length - suffixLength) === format.keypadDecimalSeparator;

    return isKeypadDecimalInsertion
        ? `${nextText.slice(0, prefixLength)}${format.decimalSeparator}${nextText.slice(prefixLength + 1)}`
        : nextText;
};

const isSecondDecimalMark = (previousText: string, editedText: string, decimalSeparator: string): boolean => {
    const prefixLength = getCommonPrefixLength(previousText, editedText);
    const decimalIndex = previousText.indexOf(decimalSeparator);
    const insertedText = editedText.slice(prefixLength, prefixLength + 1);
    const isSingleInsertion =
        editedText.length === previousText.length + 1 && editedText.slice(prefixLength + 1) === previousText.slice(prefixLength);

    return (
        isSingleInsertion &&
        decimalIndex !== -1 &&
        (insertedText === decimalSeparator || (DECIMAL_MARKS.has(insertedText) && prefixLength > decimalIndex))
    );
};

export const applyAmountEdit = (
    previousText: string,
    nextText: string,
    format: Omit<AmountFormatInterface, 'format'>,
    displayGroupingSeparator: string
): EditedAmountTextInterface | null => {
    const editedText = removeDeletedGroupingSeparator(
        previousText,
        normalizeKeypadDecimal(previousText, nextText, format),
        displayGroupingSeparator
    );
    const parsedAmount = parseAmountText(editedText, format);

    if (!isDefined(parsedAmount)) {
        return null;
    }

    const countDigits = (text: string) => Array.from(text).filter(isDigit).length;
    const isRejectedKeystroke =
        (editedText.length === previousText.length + 1 && countDigits(parsedAmount.text) < countDigits(editedText)) ||
        isSecondDecimalMark(previousText, editedText, format.decimalSeparator);
    const previousAmount = parseAmountText(previousText, format);

    if (isRejectedKeystroke && isDefined(previousAmount)) {
        return { text: previousText, value: previousAmount.value, caret: getCommonPrefixLength(previousText, editedText) };
    }

    const isCaretAnchor = (char: string) => isDigit(char) || char === format.decimalSeparator;
    const countAnchors = (text: string) => Array.from(text).filter(isCaretAnchor).length;
    const suffixLength = getCommonSuffixLength(previousText, editedText, getCommonPrefixLength(previousText, editedText));
    const anchorsAfterCaret = countAnchors(editedText.slice(editedText.length - suffixLength));
    const text = groupAmountText(parsedAmount.text, format.decimalSeparator, displayGroupingSeparator);
    const caret = Array.from({ length: text.length + 1 }, (_, index) => index).findIndex(
        index => countAnchors(text.slice(index)) <= anchorsAfterCaret
    );

    return { text, value: parsedAmount.value, caret };
};
