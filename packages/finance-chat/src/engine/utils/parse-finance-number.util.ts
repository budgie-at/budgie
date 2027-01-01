import { isDefined } from '@rnw-community/shared';

const COMMA_GROUPS = /^[+-]?[1-9]\d{0,2}(?:,\d{3})+(?:\.\d+)?$/u;
const DOT_GROUPS = /^[+-]?[1-9]\d{0,2}(?:\.\d{3})+(?:,\d+)?$/u;
const SPACE_GROUPS = /^[+-]?[1-9]\d{0,2}(?:['’\p{Zs}]\d{3})+(?:[.,]\d+)?$/u;
const PLAIN_DECIMAL = /^[+-]?\d+(?:[.,]\d+)?$/u;
const SPACE_SEPARATOR = /['’\p{Zs}]/gu;

const normalize = (token: string, fromTool: boolean): string | null => {
    if (COMMA_GROUPS.test(token)) {
        return token.replaceAll(',', '');
    }

    if (!fromTool && DOT_GROUPS.test(token)) {
        return token.replaceAll('.', '').replaceAll(',', '.');
    }

    if (SPACE_GROUPS.test(token)) {
        return token.replaceAll(SPACE_SEPARATOR, '').replaceAll(',', '.');
    }

    return PLAIN_DECIMAL.test(token) ? token.replaceAll(',', '.') : null;
};

export const parseFinanceNumber = (token: string, fromTool = false): number | null => {
    const normalized = normalize(token.replaceAll('−', '-'), fromTool);

    if (!isDefined(normalized)) {
        return null;
    }

    return Number.isSafeInteger(Number(normalized.replaceAll('.', ''))) ? Number(normalized) : null;
};
