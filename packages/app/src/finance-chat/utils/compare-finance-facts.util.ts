import { LanguageEnum } from '@budgie/contracts';
import * as Schema from 'effect/Schema';

import { isString, isDefined } from '@rnw-community/shared';

import type { FinanceHousehold } from '../interface/finance-household.type';

const equivalent = Schema.toEquivalence(Schema.Json);

const isRows = Schema.is(Schema.Array(Schema.JsonObject));

const localizedVisual = (value: Readonly<Record<string, Schema.Json>>) => {
    const { rows, points } = value;

    return {
        ...value,
        ...(isRows(rows) && { tableSummary: '', rows: rows.map(row => ({ ...row, formatted: '', title: '' })) }),
        ...(isRows(points) && {
            summary: '',
            points: points.map(point => ({ ...point, label: '', formatted: '' }))
        })
    };
};

export const compareFinanceFacts = (
    expected: Schema.JsonObject,
    actual: Schema.JsonObject,
    household: Pick<FinanceHousehold, 'locale'>
) => {
    const localized = household.locale !== LanguageEnum.EN && isString(expected['insightText']);
    const normalize = (key: string, value: Schema.Json) => {
        if (localized && key === 'insightText' && isString(value)) {
            return '';
        }
        if (localized && key === 'visual' && Schema.is(Schema.JsonObject)(value)) {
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
