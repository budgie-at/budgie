import { useLingui } from '@lingui/react/macro';
import { parseISO } from 'date-fns/parseISO';

import { isDefined } from '@rnw-community/shared';

import { useFormatDate } from '../../i18n/hook/use-format-date.hook';

import type { YieldPositionSummaryInterface } from '@budgie/market';

export const useYieldDepositSubtitle = ({ accruing, deadline }: Pick<YieldPositionSummaryInterface, 'accruing' | 'deadline'>): string => {
    const { t } = useLingui();
    const { formatDayAndMonthAndYear } = useFormatDate();

    const maturity = isDefined(deadline) ? formatDayAndMonthAndYear(parseISO(deadline)) : '';

    if (!isDefined(deadline)) {
        return '';
    }

    return isDefined(accruing) ? t`Pays ${maturity}` : t`Matures ${maturity}`;
};
