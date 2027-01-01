import { isDefined } from '@rnw-community/shared';

import { parseFinanceNumber } from './parse-finance-number.util';

const TOKEN_PATTERN = /(\d{4}-\d{2}(?:-\d{2})?)|([+−-]\p{Zs}*)?(?:(\p{Sc}|[A-Z]{3})\p{Zs}*)?([+−-]?\d+(?:(?:[.,'’]|\p{Zs}(?=\d{3}(?!\d)))\d+)*)(?:\p{Zs}*(\p{Sc}|[A-Z]{3}\b|%))?|\p{N}/gu;
const CURRENCY_CODES = new Map([
    ['€', 'EUR'],
    ['$', 'USD'],
    ['£', 'GBP'],
    ['₴', 'UAH']
]);

const UNSUPPORTED_SCALE_PATTERN = /\d(?:[eE][+-]?\d|[kKmMbB]\b)/u;

export const readFinanceNumbers = (text: string, fromTool = false): readonly string[] => {
    if (UNSUPPORTED_SCALE_PATTERN.test(text)) {
        return [''];
    }

    return Array.from(text.matchAll(TOKEN_PATTERN), (match: readonly (string | undefined)[]) => {
        const [, date, sign, prefix, amount, suffix] = match;

        if (isDefined(date)) {
            return date;
        }

        const unit = prefix ?? suffix ?? '';
        const value = parseFinanceNumber((sign?.trim() ?? '') + (amount ?? ''), fromTool);

        if (!isDefined(value) || (isDefined(prefix) && isDefined(suffix))) {
            return '';
        }

        return `${CURRENCY_CODES.get(unit) ?? unit}:${value}`;
    });
};
