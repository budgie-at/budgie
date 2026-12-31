import { View } from 'react-native';

import { useToday } from '../../../@generic/hook/use-today.hook';
import { buildRecurringCalendarDays } from '../../utils/build-recurring-calendar-days.util';
import { RecurringCalendarDay } from '../recurring-calendar-day/recurring-calendar-day';
import { RecurringCalendarLegend } from '../recurring-calendar-legend/recurring-calendar-legend';
import { RecurringCalendarNavigation } from '../recurring-calendar-navigation/recurring-calendar-navigation';
import { RecurringCalendarWeekday } from '../recurring-calendar-weekday/recurring-calendar-weekday';

import type { RecurringCalendarEntryInterface } from '@budgie/recurring';

interface Props {
    readonly isLoading: boolean;
    readonly entriesByDay: ReadonlyMap<number, readonly RecurringCalendarEntryInterface[]>;
    readonly forecastedEntriesByDay: ReadonlyMap<number, readonly RecurringCalendarEntryInterface[]>;
    readonly selectedDay: number | undefined;
    readonly onSelectDay: (day: number) => void;
    readonly displayMonth: number;
    readonly displayYear: number;
    readonly onChangeMonth: (year: number, month: number) => void;
}

const REFERENCE_SUNDAY_YEAR = 2024;
const REFERENCE_SUNDAY_DAY = 7;
const NOON_HOUR = 12;
const WEEKDAY_COUNT = 7;
const WEEKDAY_DATES: readonly Date[] = Array.from(
    { length: WEEKDAY_COUNT },
    (_, index) => new Date(REFERENCE_SUNDAY_YEAR, 0, REFERENCE_SUNDAY_DAY + index, NOON_HOUR)
);

export const RecurringCalendarGrid = (props: Props) => {
    const { isLoading, entriesByDay, forecastedEntriesByDay, selectedDay, onSelectDay, displayMonth, displayYear, onChangeMonth } = props;
    const today = useToday();
    const days = buildRecurringCalendarDays(displayYear, displayMonth, selectedDay, today);
    const weeks = Array.from({ length: days.length / WEEKDAY_COUNT }, (_, index) =>
        days.slice(index * WEEKDAY_COUNT, (index + 1) * WEEKDAY_COUNT)
    );
    const hasRecordedEntries = entriesByDay.size > 0;
    const hasExpectedEntries = forecastedEntriesByDay.size > 0;

    return (
        <RecurringCalendarNavigation displayMonth={displayMonth} displayYear={displayYear} onChangeMonth={onChangeMonth}>
            <View>
                <View className="flex-row">
                    {WEEKDAY_DATES.map(date => (
                        <RecurringCalendarWeekday key={date.getDay()} date={date} />
                    ))}
                </View>
                {weeks.map((week, weekIndex) => (
                    <View key={`week-${weekIndex}`} className="flex-row">
                        {week.map(day => (
                            <RecurringCalendarDay
                                key={day.date.getDay()}
                                day={day}
                                onSelectDay={onSelectDay}
                                isLoading={isLoading}
                                entriesByDay={entriesByDay}
                                forecastedEntriesByDay={forecastedEntriesByDay}
                            />
                        ))}
                    </View>
                ))}
            </View>
            <RecurringCalendarLegend hasRecordedEntries={hasRecordedEntries} hasExpectedEntries={hasExpectedEntries} />
        </RecurringCalendarNavigation>
    );
};
