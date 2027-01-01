import { nextOccurrences } from '@budgie/recurring';
import { useLingui } from '@lingui/react/macro';
import { addDays } from 'date-fns/addDays';
import { max } from 'date-fns/max';
import { useFormContext, useWatch } from 'react-hook-form';

import { isEmptyArray, isPositiveNumber } from '@rnw-community/shared';

import { useFormatDate } from '../../i18n/hook/use-format-date.hook';
import { RecurringEndModeEnum } from '../enum/recurring-end-mode.enum';
import { RecurringRepeatChoiceEnum } from '../enum/recurring-repeat-choice.enum';
import { resolveRecurringSchedule } from '../utils/resolve-recurring-schedule.util';

import { useRecurringNow } from './use-recurring-now.hook';

import type { RecurringSeriesFormValues } from '../constant/recurring-series-form-schema.constant';

const PREVIEW_COUNT = 3;

export const useRecurringSchedulePreview = (): string | null => {
    const { t } = useLingui();
    const { control } = useFormContext<RecurringSeriesFormValues>();
    const { formatMonthAndDay } = useFormatDate();
    const now = useRecurringNow();
    const [repeat, customInterval, customUnit, anchorDate, endMode, endsOn, endsAfterCount] = useWatch({
        control,
        name: ['repeat', 'customInterval', 'customUnit', 'anchorDate', 'endMode', 'endsOn', 'endsAfterCount']
    });

    const isScheduleValid =
        (repeat !== RecurringRepeatChoiceEnum.CUSTOM || isPositiveNumber(customInterval)) &&
        (endMode !== RecurringEndModeEnum.AFTER_COUNT || isPositiveNumber(endsAfterCount));

    if (!isScheduleValid) {
        return null;
    }

    const schedule = resolveRecurringSchedule({ repeat, customInterval, customUnit, anchorDate, endMode, endsOn, endsAfterCount });
    const afterFirstPayment = addDays(schedule.anchorDate, 1);
    const upcoming = nextOccurrences(schedule, max([afterFirstPayment, now]), PREVIEW_COUNT + 1);

    if (isEmptyArray(upcoming)) {
        return isEmptyArray(nextOccurrences(schedule, afterFirstPayment, 1)) ? t`Only one payment` : null;
    }

    const dates = upcoming.slice(0, PREVIEW_COUNT).map(formatMonthAndDay).join(', ');

    return upcoming.length > PREVIEW_COUNT ? t`Then ${dates}…` : t`Then ${dates}`;
};
