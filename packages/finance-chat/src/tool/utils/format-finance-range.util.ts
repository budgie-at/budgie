import { isSameDay } from 'date-fns/isSameDay';
import { isSameYear } from 'date-fns/isSameYear';

import type { ResolvedFinancePeriodInterface } from '../interface/resolved-finance-period.interface';
import type { LanguageEnum } from '@budgie/contracts';

export const formatFinanceRange = (language: LanguageEnum, { from, to }: Pick<ResolvedFinancePeriodInterface, 'from' | 'to'>) => {
    const dayAndMonth = { day: 'numeric', month: 'short' } as const;
    const fullFormat = new Intl.DateTimeFormat(language, { ...dayAndMonth, year: 'numeric' });

    if ('formatRange' in Intl.DateTimeFormat.prototype) {
        return fullFormat.formatRange(from, to);
    }

    const startFormat = isSameYear(from, to) ? new Intl.DateTimeFormat(language, dayAndMonth) : fullFormat;

    return isSameDay(from, to) ? fullFormat.format(to) : `${startFormat.format(from)} – ${fullFormat.format(to)}`;
};
