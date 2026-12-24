const GROUP_SIZE = 3;

export const groupAmountText = (text: string, decimalSeparator: string, groupingSeparator: string): string => {
    const decimalIndex = text.indexOf(decimalSeparator);
    const integerEnd = decimalIndex === -1 ? text.length : decimalIndex;
    const signLength = text.startsWith('-') ? 1 : 0;
    const integerDigits = text.slice(signLength, integerEnd);
    const groupedDigits = Array.from(integerDigits)
        .map((digit, index) => (index > 0 && (integerDigits.length - index) % GROUP_SIZE === 0 ? `${groupingSeparator}${digit}` : digit))
        .join('');

    return `${text.slice(0, signLength)}${groupedDigits}${text.slice(integerEnd)}`;
};
