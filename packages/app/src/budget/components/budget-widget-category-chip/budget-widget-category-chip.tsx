import { cva } from 'class-variance-authority';
import { Text, View } from 'react-native';

import { isPositiveNumber } from '@rnw-community/shared';

import { BudgetBarTone, resolveBudgetBarTone } from '../../utils/resolve-budget-bar-tone.util';

const PERCENT_MULTIPLIER = 100;

const percentTextVariants = cva<{ tone: Record<BudgetBarTone, string> }>('text-xs font-medium', {
    variants: {
        tone: {
            green: 'text-primary',
            yellow: 'text-warning-strong',
            red: 'text-destructive-strong'
        }
    }
});

interface Props {
    readonly categoryTitle: string;
    readonly limitAmount: number;
    readonly spent: number;
    readonly testID?: string;
    readonly spentTestID?: string;
}

export const BudgetWidgetCategoryChip = ({ categoryTitle, limitAmount, spent, testID, spentTestID }: Props) => {
    const ratio = isPositiveNumber(limitAmount) ? spent / limitAmount : 0;
    const percentLabel = `${Math.round(ratio * PERCENT_MULTIPLIER)}%`;

    return (
        <View testID={testID} collapsable={false} className="shrink flex-row items-center gap-x-xs">
            <Text className="shrink text-secondary-foreground text-xs" numberOfLines={1}>
                {categoryTitle}
            </Text>
            <Text testID={spentTestID} className={percentTextVariants({ tone: resolveBudgetBarTone(ratio) })}>
                {percentLabel}
            </Text>
        </View>
    );
};
