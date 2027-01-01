import { LanguageEnum } from '@budgie/contracts';
import { isValid } from 'date-fns/isValid';
import { parseISO } from 'date-fns/parseISO';

import { isDefined, isNotEmptyArray, isNotEmptyString, isString } from '@rnw-community/shared';

import { FINANCE_TOOL_PERIOD_VERSUS, FINANCE_TOOL_VALUE } from '../constant/finance-tool-text.constant';
import { UNVALUED_ACCOUNTS_RESULT } from '../constant/unvalued-accounts-result.constant';

import type { FinanceToolResultInterface } from '../../engine/interface/finance-tool-result.interface';

const LANGUAGE_INDEX = {
    [LanguageEnum.EN]: 0,
    [LanguageEnum.UK]: 1,
    [LanguageEnum.DE]: 2,
    [LanguageEnum.FR]: 3,
    [LanguageEnum.ES]: 4
} as const satisfies Record<LanguageEnum, number>;

const amount = (value: string, language: LanguageEnum) =>
    value.replace(/^([^\d\s]*\s?)(\d+(?:,\d{3})*(?:\.\d{1,20})?)(?=\s|%|$)/u, (_match, prefix: string, digits: string) => {
        const places = digits.split('.').at(1)?.length ?? 0;
        const format = new Intl.NumberFormat(language, { minimumFractionDigits: places, maximumFractionDigits: places });

        return prefix + format.format(Number(digits.replaceAll(',', '')));
    });

const calendarLabel = (value: Date | string, language: LanguageEnum, includeYear = true) => {
    const date = isString(value) ? parseISO(value) : value;
    const monthOnly = isString(value) && /^\d{4}-\d{2}$/u.test(value);

    if (!isValid(date)) {
        return '';
    }

    return new Intl.DateTimeFormat(language, {
        month: 'long',
        ...(!monthOnly && { day: 'numeric' }),
        ...(includeYear && { year: 'numeric' })
    }).format(date);
};

const periodLabels = (result: FinanceToolResultInterface, language: LanguageEnum) => {
    const range = (dates: readonly (Date | string)[]) =>
        [...new Set(dates.map(date => calendarLabel(date, language)).filter(isNotEmptyString))].join(' – ');

    return isNotEmptyArray(result.periods)
        ? result.periods.map(({ from, to }) => range([from, to].filter(isDefined)))
        : result.resolvedPeriod?.split(FINANCE_TOOL_PERIOD_VERSUS).map(period => range(period.split('..'))) ?? [];
};

export const localizeFinanceResult = (result: FinanceToolResultInterface, language: LanguageEnum) => {
    const text = (...words: [english: string, ukrainian: string, german: string, french: string, spanish: string]) =>
        words[LANGUAGE_INDEX[language]];
    const rateWarning = text('Missing exchange rates.', 'Бракує курсів.', 'Kurse fehlen.', 'Taux manquants.', 'Faltan tipos de cambio.');
    const missingRates = result.note === UNVALUED_ACCOUNTS_RESULT.note ? rateWarning : null;
    const read = (fields: FinanceToolResultInterface['summary']) => (key: string, label = '') => {
        const value = fields.find(field => field.key === key)?.value.trim().replaceAll(/\s+/gu, ' ') ?? '';

        if (!isNotEmptyString(value) || ['name', 'title', 'category', 'grew', 'candidate', 'due_count_next_14_days'].includes(key)) {
            return value;
        }

        if (['date', 'month', 'runs_out', 'reached_in', 'due', 'peak_month'].includes(key)) {
            return calendarLabel(value, language, key !== 'due' && key !== 'peak_month');
        }

        const displayValue = key === 'months_money_lasts' ? value.replaceAll(FINANCE_TOOL_VALUE.MORE_THAN, '>') : value;

        return `${label} ${amount(displayValue, language)}`.trim();
    };

    return {
        result,
        language,
        text,
        rateWarning,
        missingRates,
        get: read(result.summary),
        rows: result.rows.map(read),
        periodLabels: () => periodLabels(result, language)
    };
};
