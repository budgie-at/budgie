import { isNotEmptyString, isPositiveNumber } from '@rnw-community/shared';

const DECIMAL_MARKS = new Set(['.', ',']);
const GROUP_SIZE = 3;

const isDigit = (char: string): boolean => char >= '0' && char <= '9';

export const sanitizeAmountText = (text: string, decimalSeparator: string, groupingSeparator: string, decimalPlaces: number): string => {
    if (!isNotEmptyString(text)) {
        return '';
    }

    const separators = new Set([decimalSeparator, groupingSeparator, ...DECIMAL_MARKS]);
    const chars = Array.from(text).filter(char => isDigit(char) || separators.has(char));
    const lastSeparatorIndex = chars.reduce((lastIndex, char, index) => (separators.has(char) ? index : lastIndex), -1);
    const isTrailingSeparator = lastSeparatorIndex !== -1 && lastSeparatorIndex === chars.length - 1;
    const textBeforeTrailingSeparator = isTrailingSeparator
        ? sanitizeAmountText(chars.slice(0, chars.findLastIndex(isDigit) + 1).join(''), decimalSeparator, groupingSeparator, decimalPlaces)
        : '';

    if (textBeforeTrailingSeparator.includes(decimalSeparator)) {
        return textBeforeTrailingSeparator;
    }

    const lastSeparator = chars[lastSeparatorIndex];
    const leadingDigits = chars.slice(0, Math.max(lastSeparatorIndex, 0)).filter(isDigit).join('');
    const trailingDigits = chars.slice(lastSeparatorIndex + 1).filter(isDigit);
    const hasEarlierOtherMark = chars.slice(0, lastSeparatorIndex).some(char => DECIMAL_MARKS.has(char) && char !== lastSeparator);
    const isDecimalCandidate =
        lastSeparator === decimalSeparator ||
        (DECIMAL_MARKS.has(lastSeparator) && (lastSeparator !== groupingSeparator || hasEarlierOtherMark));
    const hasEarlierSameMark = chars.slice(0, lastSeparatorIndex).includes(lastSeparator);
    const isAmbiguousGroup =
        (lastSeparator !== decimalSeparator || hasEarlierSameMark) &&
        !hasEarlierOtherMark &&
        trailingDigits.length === GROUP_SIZE &&
        trailingDigits.length > decimalPlaces;
    const isDecimalMark = lastSeparatorIndex !== -1 && ((isDecimalCandidate && !isAmbiguousGroup) || isTrailingSeparator);

    if (!isDecimalMark) {
        return `${leadingDigits}${trailingDigits.join('')}`;
    }

    const fraction = isPositiveNumber(decimalPlaces) ? `${decimalSeparator}${trailingDigits.slice(0, decimalPlaces).join('')}` : '';

    return `${leadingDigits}${fraction}`;
};
