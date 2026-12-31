import { getInclusiveEnd } from '@budgie/budget';
import { Trans } from '@lingui/react/macro';
import { Text } from 'react-native';

import { MAX_CHROME_FONT_SIZE_MULTIPLIER } from '../../../@generic/constant/max-chrome-font-size-multiplier.constant';
import { useToday } from '../../../@generic/hook/use-today.hook';
import { useFormatDate } from '../../../i18n/hook/use-format-date.hook';
import { resolveBudgetWindow } from '../../utils/resolve-budget-window.util';

import type { BudgetEntityInterface } from '@budgie/contracts';

interface Props {
    readonly budget: BudgetEntityInterface;
}

export const BudgetSafeToSpendPeriod = ({ budget }: Props) => {
    const today = useToday();
    const { formatMonthAndDay } = useFormatDate();
    const periodEndLabel = formatMonthAndDay(getInclusiveEnd(resolveBudgetWindow(budget, today).nextPeriodStart));

    return (
        <Text maxFontSizeMultiplier={MAX_CHROME_FONT_SIZE_MULTIPLIER} className="text-secondary-foreground text-sm leading-[20px]">
            <Trans>Until {periodEndLabel}</Trans>
        </Text>
    );
};
