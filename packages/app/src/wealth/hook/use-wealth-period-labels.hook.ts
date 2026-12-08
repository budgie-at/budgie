import { useLingui } from '@lingui/react/macro';
import { parseISO } from 'date-fns/parseISO';

import { isDefined } from '@rnw-community/shared';

import { useFormatDate } from '../../i18n/hook/use-format-date.hook';
import { WealthRangeEnum } from '../enum/wealth-range.enum';

export const useWealthPeriodLabels = (range: WealthRangeEnum, baseDay: string | null, rangeStartDay: string | null) => {
    const { t } = useLingui();
    const { formatMonthAndDayAndOptionalYear } = useFormatDate();

    const rangeLabels: Record<Exclude<WealthRangeEnum, WealthRangeEnum.ALL>, string> = {
        [WealthRangeEnum.MONTH]: t`Past month`,
        [WealthRangeEnum.THREE_MONTHS]: t`Past 3 months`,
        [WealthRangeEnum.YEAR_TO_DATE]: t`Year to date`,
        [WealthRangeEnum.YEAR]: t`Past year`
    };
    const day = isDefined(baseDay) ? formatMonthAndDayAndOptionalYear(parseISO(baseDay)).replaceAll(' ', ' ') : '';
    const sinceLabel = t`since ${day}`;
    const isPartialRange = isDefined(baseDay) && (!isDefined(rangeStartDay) || baseDay > rangeStartDay);

    return { periodLabel: range === WealthRangeEnum.ALL || isPartialRange ? sinceLabel : rangeLabels[range], sinceLabel };
};
