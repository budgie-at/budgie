const NARROW_NO_BREAK_SPACE = ' ';

export const resolveGroupingSeparator = (decimalSeparator: string, groupingSeparator: string): string =>
    groupingSeparator === decimalSeparator ? NARROW_NO_BREAK_SPACE : groupingSeparator;
