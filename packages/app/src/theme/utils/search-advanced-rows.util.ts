import { DEFAULT_THEME_SCALES, THEME_COLOR_TOKENS, resolveThemeScales } from '@budgie/contracts';

import { isNotEmptyString } from '@rnw-community/shared';

import { ThemeAdvancedRowKindEnum } from '../enum/theme-advanced-row-kind.enum';

import type { ThemeAdvancedRowInterface } from '../interface/theme-advanced-row.interface';
import type { ThemeAdvancedSearchResultInterface } from '../interface/theme-advanced-search-result.interface';

const STROKE_VARIABLE = '--stroke-25';

const ALL_ROWS: readonly ThemeAdvancedRowInterface[] = [
    ...Object.keys(THEME_COLOR_TOKENS).map(name => ({ kind: ThemeAdvancedRowKindEnum.COLOR, name })),
    ...Object.keys(resolveThemeScales(DEFAULT_THEME_SCALES))
        .filter(variable => variable !== STROKE_VARIABLE)
        .map(variable => ({ kind: ThemeAdvancedRowKindEnum.SCALE, name: variable.slice(2) }))
];

const normalize = (text: string): string => text.toLowerCase().replaceAll(/[-_]+/gu, ' ');

export const searchAdvancedRows = (
    query: string,
    overriddenNames: ReadonlySet<string>,
    limit: number
): ThemeAdvancedSearchResultInterface => {
    const words = normalize(query).split(' ').filter(isNotEmptyString);
    const matching = ALL_ROWS.filter(row => words.every(word => normalize(row.name).includes(word)));
    const sorted = [...matching.filter(row => overriddenNames.has(row.name)), ...matching.filter(row => !overriddenNames.has(row.name))];

    return { rows: sorted.slice(0, limit), total: sorted.length };
};
