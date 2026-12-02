import { endOfDay } from 'date-fns/endOfDay';
import { isValid } from 'date-fns/isValid';
import { parseISO } from 'date-fns/parseISO';
import { startOfDay } from 'date-fns/startOfDay';

import { isDefined, isNotEmptyString } from '@rnw-community/shared';

import type { DateRangeInterface } from '@budgie/contracts';

const PERIOD_LABEL_PATTERN = /^(\d{4}-\d{2}-\d{2})\.\.(\d{4}-\d{2}-\d{2})$/u;

export const parseFinancePeriodLabel = (label: string | null): DateRangeInterface | null => {
    const match = isNotEmptyString(label) ? PERIOD_LABEL_PATTERN.exec(label) : null;

    if (!isDefined(match)) {
        return null;
    }

    const [, fromText, toText] = match;

    if (!isNotEmptyString(fromText) || !isNotEmptyString(toText)) {
        return null;
    }

    const from = parseISO(fromText);
    const to = parseISO(toText);

    return isValid(from) && isValid(to) ? { from: startOfDay(from), to: endOfDay(to) } : null;
};
