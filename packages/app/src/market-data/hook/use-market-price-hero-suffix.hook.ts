import { parseISO } from 'date-fns/parseISO';

import { isDefined } from '@rnw-community/shared';

import { useFormatDate } from '../../i18n/hook/use-format-date.hook';
import { isMarketPriceStale } from '../utils/is-market-price-stale.util';

export const useMarketPriceHeroSuffix = (
    latestDate: string | undefined,
    scrubbedDate: string | undefined,
    rangeLabel: string,
    rangeStartDate: string | null
) => {
    const { formatMonthAndDay, formatMonthAndDayAndOptionalYear } = useFormatDate();

    const stalePriceDate = isDefined(latestDate) && isMarketPriceStale(latestDate) ? latestDate : null;

    const formatWindow = (startDate: string, endDate: string, formatDate: (date: Date) => string) =>
        startDate === endDate ? formatDate(parseISO(endDate)) : `${formatDate(parseISO(startDate))} – ${formatDate(parseISO(endDate))}`;

    if (isDefined(scrubbedDate)) {
        return {
            stalePriceDate,
            suffixLabel: isDefined(rangeStartDate)
                ? formatWindow(rangeStartDate, scrubbedDate, formatMonthAndDayAndOptionalYear)
                : formatMonthAndDayAndOptionalYear(parseISO(scrubbedDate))
        };
    }

    return {
        stalePriceDate,
        suffixLabel:
            isDefined(stalePriceDate) && isDefined(rangeStartDate)
                ? formatWindow(rangeStartDate, stalePriceDate, formatMonthAndDay)
                : rangeLabel
    };
};
