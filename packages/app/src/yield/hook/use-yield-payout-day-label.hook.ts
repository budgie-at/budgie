import { useFormatDate } from '../../i18n/hook/use-format-date.hook';
import { YieldPayoutDateFormatEnum } from '../enum/yield-payout-date-format.enum';

export const useYieldPayoutDayLabel = () => {
    const { formatMonthAndDay, formatMonthAndYear, formatDayAndMonthAndYear } = useFormatDate();

    return (day: Date, dateFormat: YieldPayoutDateFormatEnum, isMerged: boolean): string => {
        const isStandalone = dateFormat === YieldPayoutDateFormatEnum.DAY_MONTH_YEAR;

        if (isMerged) {
            return isStandalone ? formatMonthAndYear(day) : '';
        }

        return isStandalone ? formatDayAndMonthAndYear(day) : formatMonthAndDay(day);
    };
};
