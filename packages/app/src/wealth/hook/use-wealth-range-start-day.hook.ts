import { formatISO } from 'date-fns/formatISO';
import { startOfYear } from 'date-fns/startOfYear';
import { subMonths } from 'date-fns/subMonths';
import { subYears } from 'date-fns/subYears';

import { isDefined } from '@rnw-community/shared';

import { useToday } from '../../@generic/hook/use-today.hook';
import { WealthRangeEnum } from '../enum/wealth-range.enum';

const RANGE_STARTS: Record<WealthRangeEnum, ((today: Date) => Date) | null> = {
    [WealthRangeEnum.MONTH]: today => subMonths(today, 1),
    [WealthRangeEnum.THREE_MONTHS]: today => subMonths(today, 3),
    [WealthRangeEnum.YEAR_TO_DATE]: startOfYear,
    [WealthRangeEnum.YEAR]: today => subYears(today, 1),
    [WealthRangeEnum.ALL]: null
};

export const useWealthRangeStartDay = (range: WealthRangeEnum): string | null => {
    const today = useToday();
    const rangeStart = RANGE_STARTS[range];

    return isDefined(rangeStart) ? formatISO(rangeStart(today), { representation: 'date' }) : null;
};
