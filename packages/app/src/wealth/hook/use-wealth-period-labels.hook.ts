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
    const day = isDefined(baseDay) ? formatMonthAndDayAndOptionalYear(parseISO(baseDay)).replaceAll(' ', '\u00A0') : '';
    const isPartialRange = isDefined(baseDay) && (!isDefined(rangeStartDay) || baseDay > rangeStartDay);

    return range === WealthRangeEnum.ALL || isPartialRange ? t`Since ${day}` : rangeLabels[range];
};
