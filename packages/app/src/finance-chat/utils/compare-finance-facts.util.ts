import { LanguageEnum } from '@budgie/contracts';
import * as Schema from 'effect/Schema';

import { isArray, isRecord, isString } from '@rnw-community/shared';

import type { FinanceHousehold } from '../interface/finance-household.type';

const equivalent = Schema.toEquivalence(Schema.Json);

const localizedAmounts = (value: string, symbol: string) => {
    const parts = value.split(symbol);

    return parts.slice(1).flatMap((part, index) => {
        const match = /^(\d(?:[\d.,\s]*\d)?)[.,](\d\d)(?!\d)/u.exec(part);

        return match === null ? [] : [Number(match[1].replaceAll(/\D/gu, '') + match[2]) * (parts[index].endsWith('-') ? -1 : 1)];
    });
};

const localizedVisual = (value: Schema.Json) => {
    if (!isRecord(value)) {
        return value;
    }
    const rows = value['rows'];
    const points = value['points'];

    return {
        ...value,
        ...(isArray(rows) && { tableSummary: '', rows: rows.map(row => (isRecord(row) ? { ...row, formatted: '', title: '' } : row)) }),
        ...(isArray(points) && {
            summary: '',
            points: points.map(point => (isRecord(point) ? { ...point, label: '', formatted: '' } : point))
        })
    };
};

export const compareFinanceFacts = (
    expected: Schema.JsonObject,
    actual: Schema.JsonObject,
    household: Pick<FinanceHousehold, 'locale' | 'symbol'>
) => {
    const localized = household.locale !== LanguageEnum.EN && isString(expected['insightText']);
    const normalize = (key: string, value: Schema.Json) => {
        if (localized && key === 'insightText' && isString(value)) {
            return {
                amounts: localizedAmounts(value, household.symbol),
                percentages: Array.from(value.matchAll(/(\d+)\s*%/gu), match => Number(match[1]))
            };
        }
        if (localized && key === 'visual') {
            return localizedVisual(value);
        }
        return value;
    };
    const differences = Object.keys(expected).filter(
        key => !Object.hasOwn(actual, key) || !equivalent(normalize(key, expected[key]), normalize(key, actual[key]))
    );

    if (Object.keys(actual).some(key => !Object.hasOwn(expected, key))) {
        differences.push('unexpected');
    }

    return differences;
};
