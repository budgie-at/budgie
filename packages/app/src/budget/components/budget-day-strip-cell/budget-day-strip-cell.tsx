import { View } from 'react-native';

import { cn } from '../../../@generic/utils/cn.util';
import { BUDGET_DAY_STATE_CLASS_NAME } from '../../constant/budget-day-state-class-name.constant';
import { BudgetDayStateEnum } from '../../enum/budget-day-state.enum';

interface Props {
    readonly dayState: BudgetDayStateEnum;
}

export const BudgetDayStripCell = ({ dayState }: Props) => (
    <View className={cn('flex-1', 'rounded-[3px]', BUDGET_DAY_STATE_CLASS_NAME[dayState])} />
);
