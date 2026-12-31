import { TransactionTypeEnum } from '@budgie/contracts';
import { plural } from '@lingui/core/macro';
import { useLingui } from '@lingui/react/macro';
import { useState } from 'react';
import { View } from 'react-native';

import { FilterSheetApply } from '../../../@generic/component/filter-sheet/filter-sheet-apply/filter-sheet-apply';
import { ScrollableSheetCard } from '../../../@generic/component/scrollable-sheet-card/scrollable-sheet-card';
import { SheetTitleRow } from '../../../@generic/component/sheet-title-row/sheet-title-row';
import { MORPHING_SHEET_DESTINATION_HEIGHT_RATIO } from '../../../@generic/constant/morphing-sheet-height-ratio.constant';
import { useMorphingSheetCommit } from '../../../@generic/hook/use-morphing-sheet-commit.hook';
import { toggleFilterSelection } from '../../utils/toggle-filter-selection.util';
import { TransactionFiltersSelector } from '../transaction-filters/transaction-filters.selector';
import { TransactionTypeFilterItem } from '../transaction-type-filter/transaction-type-filter-item';

import type { ModalResult } from '../../../@generic/type/modal-result.type';

const TRANSACTION_TYPE_ROWS = [
    [TransactionTypeEnum.EXPENSE, TransactionTypeEnum.INCOME],
    [TransactionTypeEnum.TRANSFER, TransactionTypeEnum.DEBT]
];

interface Props {
    readonly value: TransactionTypeEnum[] | null;
    readonly onCommit: (result: ModalResult<'/transaction-type-filter'>) => void;
}

export const TransactionTypeFilterContent = ({ value, onCommit }: Props) => {
    const { t } = useLingui();
    const [selectedTypes, setSelectedTypes] = useState<TransactionTypeEnum[] | null>(value);
    const commit = useMorphingSheetCommit(onCommit);

    const handleSelect = (selected: TransactionTypeEnum) => void setSelectedTypes(previous => toggleFilterSelection(previous, [selected]));
    const handleApply = () => void commit({ value: selectedTypes });

    const localSelectedCount = selectedTypes?.length ?? 0;
    const applyLabel = t({
        message: plural(localSelectedCount, {
            0: 'Show all types',
            one: 'Show # type',
            other: 'Show # types'
        })
    });

    return (
        <ScrollableSheetCard
            header={<SheetTitleRow title={t`Type`} />}
            ratio={MORPHING_SHEET_DESTINATION_HEIGHT_RATIO}
            contentClassName="gap-y-sm px-3xl"
            footer={<FilterSheetApply onApply={handleApply} label={applyLabel} testID={TransactionFiltersSelector.TypeApplyButton} />}
        >
            {TRANSACTION_TYPE_ROWS.map(row => (
                <View className="h-[96px] flex-row gap-x-sm" key={row.join('-')}>
                    {row.map(type => (
                        <View className="flex-1" key={type}>
                            <TransactionTypeFilterItem
                                type={type}
                                onSelect={handleSelect}
                                isSelected={selectedTypes?.includes(type) ?? false}
                            />
                        </View>
                    ))}
                </View>
            ))}
        </ScrollableSheetCard>
    );
};
