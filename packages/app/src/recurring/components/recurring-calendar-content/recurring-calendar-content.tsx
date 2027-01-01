import { convertFromMicroUnits } from '@budgie/contracts';
import { useAtomValue } from '@effect/atom-react/Hooks';
import { Trans, useLingui } from '@lingui/react/macro';
import { useReducer } from 'react';

import { ScreenChromeScrollView } from '@rnw-community/react-native-screen-chrome';
import { isDefined, isNotEmptyArray, isPositiveNumber } from '@rnw-community/shared';

import { LoadingContent } from '../../../@generic/component/loading-content/loading-content';
import { MenuSpacer } from '../../../@generic/component/menu-spacer/menu-spacer';
import { SearchablePageErrorState } from '../../../@generic/component/searchable-page-error-state/searchable-page-error-state';
import { useToday } from '../../../@generic/hook/use-today.hook';
import { getCachedDateTimeFormat } from '../../../@generic/utils/date/get-cached-date-time-format.util';
import { useDisplayFormatDigits } from '../../../i18n/hook/use-display-format-digits.hook';
import { useFormatDate } from '../../../i18n/hook/use-format-date.hook';
import { useLocaleInfo } from '../../../i18n/hook/use-locale-info.hook';
import { defaultInstrumentAtom } from '../../../settings/constants/settings-atoms.constant';
import { RecurringCalendarActionTypeEnum } from '../../enum/recurring-calendar-action-type.enum';
import { useRecurringCalendar } from '../../hook/use-recurring-calendar.hook';
import { recurringCalendarReducer } from '../../utils/recurring-calendar-reducer.util';
import { RecurringCalendarEmptyState } from '../recurring-calendar-empty-state/recurring-calendar-empty-state';
import { RecurringCalendarEntryList } from '../recurring-calendar-entry-list/recurring-calendar-entry-list';
import { RecurringCalendarGrid } from '../recurring-calendar-grid/recurring-calendar-grid';
import { RecurringCalendarSummary } from '../recurring-calendar-summary/recurring-calendar-summary';

import { RecurringCalendarSelector } from './recurring-calendar.selector';

import type { RecurringCalendarEntryInterface } from '@budgie/recurring';
import type { ReactNode } from 'react';

const scrollStyle = { flex: 1 };

const scrollContentStyle = { paddingTop: 4, paddingBottom: 20, rowGap: 8 };

const EMPTY_ENTRIES_BY_DAY: ReadonlyMap<number, readonly RecurringCalendarEntryInterface[]> = new Map();

interface Props {
    readonly header: ReactNode;
}

// eslint-disable-next-line max-statements, max-lines-per-function -- Page orchestration component with multiple hooks, state, and forecast logic
export const RecurringCalendarContent = ({ header }: Props) => {
    const { t } = useLingui();
    const { formatFullMonth } = useFormatDate();
    const { languageTag } = useLocaleInfo();
    const defaultInstrument = useAtomValue(defaultInstrumentAtom);
    const formatDigits = useDisplayFormatDigits();

    const now = useToday();
    const [{ displayMonth, displayYear, selectedDay }, dispatch] = useReducer(recurringCalendarReducer, {
        displayMonth: now.getMonth(),
        displayYear: now.getFullYear()
    });
    const { data, isFailed, retry } = useRecurringCalendar(displayYear, displayMonth);
    const displayedMonthName = formatFullMonth(new Date(displayYear, displayMonth, 1));
    const summaryTitle = t`${displayedMonthName} bills`;
    const isLoading = !isDefined(data);

    const entriesByDay = data?.entriesByDay ?? EMPTY_ENTRIES_BY_DAY;
    const forecastedEntriesByDay = data?.forecastedEntriesByDay ?? EMPTY_ENTRIES_BY_DAY;
    const totalAmount = data?.totalAmount ?? 0;
    const forecastedTotalAmount = data?.forecastedTotalAmount ?? 0;
    const allRecordedEntries = [...entriesByDay.values()].flat().sort((left, right) => left.dayOfMonth - right.dayOfMonth);
    const allForecastedEntries = [...forecastedEntriesByDay.values()].flat().sort((left, right) => left.dayOfMonth - right.dayOfMonth);
    const hasEntries = entriesByDay.size > 0 || forecastedEntriesByDay.size > 0;
    const hasDetectedPayments = isPositiveNumber(data?.committedMonthlyExpense);
    const formattedForecastedTotal = formatDigits(forecastedTotalAmount, defaultInstrument.symbol);

    const hasSelectedDay = isDefined(selectedDay);
    const selectedEntries = isDefined(selectedDay)
        ? [...(entriesByDay.get(selectedDay) ?? []), ...(forecastedEntriesByDay.get(selectedDay) ?? [])]
        : [];
    const showExpectedList = !hasSelectedDay && isNotEmptyArray(allForecastedEntries);
    const showRecordedList = !hasSelectedDay && isNotEmptyArray(allRecordedEntries);
    const formattedDayExpense = formatDigits(
        convertFromMicroUnits(selectedEntries.reduce((total, entry) => total + entry.latestAmount, 0)),
        defaultInstrument.symbol
    );
    const selectedDayTotal = isNotEmptyArray(selectedEntries) ? formattedDayExpense : '';

    const handleSelectDay = (day: number) => {
        dispatch({ type: RecurringCalendarActionTypeEnum.DAY_TOGGLED, day });
    };

    const handleChangeMonth = (year: number, month: number) => {
        dispatch({ type: RecurringCalendarActionTypeEnum.MONTH_CHANGED, year, month });
    };

    return (
        <ScreenChromeScrollView
            style={scrollStyle}
            testID={RecurringCalendarSelector.Container}
            contentContainerStyle={scrollContentStyle}
            includeTopSafeArea={false}
            contentInsetTop={12}
            contentInsetMode="additive"
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
        >
            {header}
            {isFailed ? (
                <SearchablePageErrorState onRetry={retry} />
            ) : (
                <>
                    <RecurringCalendarSummary
                        title={summaryTitle}
                        isLoading={isLoading}
                        formattedTotal={formatDigits(totalAmount + forecastedTotalAmount, defaultInstrument.symbol)}
                        formattedExpected={formattedForecastedTotal}
                        formattedRecorded={formatDigits(totalAmount, defaultInstrument.symbol)}
                    />

                    <RecurringCalendarGrid
                        isLoading={isLoading}
                        entriesByDay={entriesByDay}
                        forecastedEntriesByDay={forecastedEntriesByDay}
                        selectedDay={selectedDay}
                        onSelectDay={handleSelectDay}
                        displayMonth={displayMonth}
                        displayYear={displayYear}
                        onChangeMonth={handleChangeMonth}
                    />

                    <LoadingContent isLoading={isLoading} className="gap-y-sm" loadingIndicator={null}>
                        {hasSelectedDay ? (
                            <RecurringCalendarEntryList
                                headerTestID={RecurringCalendarSelector.SelectedDayHeader(selectedDay)}
                                title={getCachedDateTimeFormat(languageTag, { weekday: 'short', month: 'short', day: 'numeric' }).format(
                                    new Date(displayYear, displayMonth, selectedDay)
                                )}
                                formattedTotal={selectedDayTotal}
                                entries={selectedEntries}
                                emptyContent={
                                    <RecurringCalendarEmptyState
                                        title={t`No recurring payments on this day`}
                                        testID={RecurringCalendarSelector.SelectedDayEmptyState}
                                    />
                                }
                            />
                        ) : null}

                        {showExpectedList ? (
                            <RecurringCalendarEntryList
                                headerTestID={RecurringCalendarSelector.ExpectedHeader}
                                title={<Trans>Still to pay</Trans>}
                                entries={allForecastedEntries}
                                displayMonth={displayMonth}
                                displayYear={displayYear}
                            />
                        ) : null}

                        {showRecordedList ? (
                            <RecurringCalendarEntryList
                                headerTestID={RecurringCalendarSelector.RecordedHeader}
                                title={<Trans>Paid</Trans>}
                                entries={allRecordedEntries}
                                displayMonth={displayMonth}
                                displayYear={displayYear}
                            />
                        ) : null}

                        {!hasEntries && !hasSelectedDay ? (
                            <RecurringCalendarEmptyState title={t`No recurring payments in ${displayedMonthName}`}>
                                {hasDetectedPayments ? (
                                    <Trans>View your payments in another month.</Trans>
                                ) : (
                                    <Trans>Recurring payments are detected automatically from your transactions.</Trans>
                                )}
                            </RecurringCalendarEmptyState>
                        ) : null}
                    </LoadingContent>
                </>
            )}
            <MenuSpacer />
        </ScreenChromeScrollView>
    );
};
