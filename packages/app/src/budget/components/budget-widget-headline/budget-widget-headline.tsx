import { convertFromMicroUnits } from '@budgie/contracts';
import { Trans, useLingui } from '@lingui/react/macro';
import { Text, View } from 'react-native';

import { ProtectedText } from '../../../@generic/component/protected-text/protected-text';
import { useIsLargeTextSize } from '../../../@generic/hook/use-is-large-text-size.hook';
import { useProtectedAmountLabel } from '../../../@generic/hook/use-protected-amount-label.hook';
import { cn } from '../../../@generic/utils/cn.util';
import { BUDGET_PACE_TEXT_CLASS_NAME } from '../../constant/budget-pace-text-class-name.constant';

import type { BudgetDisplayStatusInterface } from '../../interface/budget-display-status.interface';
import type { BudgetProjectionScopeInterface } from '@budgie/budget';

interface Props {
    readonly scope: BudgetProjectionScopeInterface;
    readonly displayStatus: BudgetDisplayStatusInterface;
    readonly currencySymbol: string;
}

export const BudgetWidgetHeadline = ({ scope, displayStatus, currencySymbol }: Props) => {
    const { t } = useLingui();
    const formatProtectedAmount = useProtectedAmountLabel();
    const isStacked = useIsLargeTextSize();
    const statusClassName = BUDGET_PACE_TEXT_CLASS_NAME[displayStatus.tone];
    const statusLabel = t(displayStatus.label);
    const safePerDayAmount = formatProtectedAmount(convertFromMicroUnits(scope.safePerDay), currencySymbol);

    const containerClassName = isStacked ? 'gap-y-xxs' : 'flex-row items-center justify-between gap-x-md';
    const amountRowClassName = isStacked ? 'flex-row flex-wrap items-baseline gap-x-sm' : 'flex-row items-baseline gap-x-sm shrink';

    return (
        <View className={containerClassName}>
            <View className={amountRowClassName}>
                <ProtectedText
                    className="shrink text-3xl font-bold tabular-nums text-primary"
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.6}
                >
                    {safePerDayAmount}
                </ProtectedText>
                <Text className="text-md font-medium text-secondary-foreground">
                    <Trans>/ day</Trans>
                </Text>
            </View>
            <Text className={cn('text-sm font-semibold', statusClassName)}>{statusLabel}</Text>
        </View>
    );
};
