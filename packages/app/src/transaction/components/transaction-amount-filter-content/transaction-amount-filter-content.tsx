import { AmountRangeInterface } from '@budgie/contracts';
import { Trans, useLingui } from '@lingui/react/macro';
import { useState } from 'react';
import { Text, View } from 'react-native';

import { isDefined, isPositiveNumber } from '@rnw-community/shared';

import { AmountInput } from '../../../@generic/component/amount-input/amount-input';
import { FilterSheetApply } from '../../../@generic/component/filter-sheet/filter-sheet-apply/filter-sheet-apply';
import { FormItem } from '../../../@generic/component/form-item/form-item';
import { ScrollableSheetCard } from '../../../@generic/component/scrollable-sheet-card/scrollable-sheet-card';
import { SheetTitleRow } from '../../../@generic/component/sheet-title-row/sheet-title-row';
import { MORPHING_SHEET_DESTINATION_HEIGHT_RATIO } from '../../../@generic/constant/morphing-sheet-height-ratio.constant';
import { useMorphingSheetCommit } from '../../../@generic/hook/use-morphing-sheet-commit.hook';
import { TransactionFiltersSelector } from '../transaction-filters/transaction-filters.selector';

import type { ModalResult } from '../../../@generic/type/modal-result.type';

interface Props {
    readonly value: AmountRangeInterface | null;
    readonly onCommit: (result: ModalResult<'/transaction-amount-filter'>) => void;
}

export const TransactionAmountFilterContent = ({ value, onCommit }: Props) => {
    const { t } = useLingui();
    const [fromValue, setFromValue] = useState(value?.from ?? 0);
    const [toValue, setToValue] = useState(value?.to ?? 0);
    const commit = useMorphingSheetCommit(onCommit);

    const handleApply = () => {
        const from = isPositiveNumber(fromValue) ? fromValue : null;
        const to = isPositiveNumber(toValue) ? toValue : null;
        const range: AmountRangeInterface | null = isDefined(from) || isDefined(to) ? { from, to } : null;

        void commit({ value: range });
    };

    const hasSelected = isPositiveNumber(fromValue) || isPositiveNumber(toValue);
    const applyLabel = hasSelected ? t`Show selected range` : t`Show all amounts`;

    return (
        <ScrollableSheetCard
            header={<SheetTitleRow title={t`Filter by amount`} />}
            ratio={MORPHING_SHEET_DESTINATION_HEIGHT_RATIO}
            contentClassName="gap-y-lg px-3xl"
            footer={<FilterSheetApply onApply={handleApply} label={applyLabel} testID={TransactionFiltersSelector.AmountApplyButton} />}
        >
            <Text className="text-secondary-foreground text-center text-sm">
                <Trans>Applies to all currencies.</Trans>
            </Text>

            <View className="gap-y-lg">
                <FormItem label={t`From`}>
                    <AmountInput
                        size="lg"
                        inputClassName="dark:bg-surface-fill"
                        value={fromValue}
                        onChangeValue={setFromValue}
                        placeholder={t`Minimum amount`}
                        testID={TransactionFiltersSelector.AmountFromInput}
                        autoFocus
                    />
                </FormItem>

                <FormItem label={t`To`}>
                    <AmountInput
                        size="lg"
                        inputClassName="dark:bg-surface-fill"
                        value={toValue}
                        onChangeValue={setToValue}
                        placeholder={t`Maximum amount`}
                        testID={TransactionFiltersSelector.AmountToInput}
                    />
                </FormItem>
            </View>
        </ScrollableSheetCard>
    );
};
