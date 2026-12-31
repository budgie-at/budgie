import { TransactionConsolidationTypeEnum, UserIconNameEnum } from '@budgie/contracts';
import { useLingui } from '@lingui/react/macro';
import { useDeferredValue, useState } from 'react';
import { View } from 'react-native';

import { isDefined, isEmptyArray, isNotEmptyString } from '@rnw-community/shared';

import { EmptyState } from '../../../@generic/component/empty-state/empty-state';
import { GroupedListSectionTitle } from '../../../@generic/component/grouped-list-section-title/grouped-list-section-title';
import { LoadingContent } from '../../../@generic/component/loading-content/loading-content';
import { SelectorSearchRow } from '../../../@generic/component/selector-search-row/selector-search-row';
import { SheetScrollView } from '../../../@generic/component/sheet-scroll-view/sheet-scroll-view';
import { SheetSurface } from '../../../@generic/component/sheet-surface/sheet-surface';
import { SheetTitleRow } from '../../../@generic/component/sheet-title-row/sheet-title-row';
import { useMorphingSheetDismiss } from '../../../@generic/context/morphing-sheet.context';
import { ConvertToRefundModalSelector } from '../../../app/convert-to-refund-modal.selector';
import { useConvertToRefundAction } from '../../hook/use-convert-to-refund-action.hook';
import { useRevertConsolidation } from '../../hook/use-revert-consolidation.hook';
import { useGetTransactionByIdQuery } from '../../query/use-get-transaction-by-id.query';
import { useRefundableExpenseCandidatesQuery } from '../../query/use-refundable-expense-candidates.query';
import { getTransactionListRowPosition } from '../../utils/get-transaction-list-row-position.util';
import { ConvertToRefundFooter } from '../convert-to-refund-footer/convert-to-refund-footer';
import { TransactionPickerContext } from '../transaction-picker-context/transaction-picker-context';
import { TransactionPickerFailure } from '../transaction-picker-failure/transaction-picker-failure';
import { TransactionPickerRow } from '../transaction-picker-row/transaction-picker-row';

import type { TransactionPickerItemInterface } from '../../interface/transaction-picker-item.interface';

interface Props {
    readonly refundIncomeTransactionId: number;
    readonly onCommit: (result: number) => void;
}

export const ConvertToRefundContent = ({ refundIncomeTransactionId, onCommit }: Props) => {
    const { t } = useLingui();
    const dismiss = useMorphingSheetDismiss();
    const [search, setSearch] = useState('');
    const deferredSearch = useDeferredValue(search);
    const [selectedCandidate, setSelectedCandidate] = useState<TransactionPickerItemInterface | null>(null);
    const { transaction } = useGetTransactionByIdQuery(refundIncomeTransactionId);
    const { candidates, errorMessage, isLoading, retry } = useRefundableExpenseCandidatesQuery(refundIncomeTransactionId, deferredSearch);
    const showRevert =
        transaction?.consolidationType === TransactionConsolidationTypeEnum.REFUND ||
        isDefined(transaction?.consolidationParentTransactionId);

    const handleSearchChange = (value: string) => {
        setSearch(value);
        setSelectedCandidate(null);
    };

    const revertRefund = useRevertConsolidation(transaction?.consolidationParentTransactionId ?? refundIncomeTransactionId, dismiss, true);
    const { convert, isLoading: isConverting } = useConvertToRefundAction(refundIncomeTransactionId, selectedCandidate, onCommit);
    const showEmpty = isEmptyArray(candidates) && !isNotEmptyString(errorMessage);

    return (
        <SheetSurface
            header={<SheetTitleRow title={t`Refund`} closeLabel={t`Cancel`} disabled={isConverting} />}
            footer={
                <ConvertToRefundFooter
                    selectedCandidate={selectedCandidate}
                    showRevert={showRevert}
                    onConvert={convert}
                    isConverting={isConverting}
                    onRevert={revertRefund}
                />
            }
        >
            <SheetScrollView className="flex-1" contentContainerClassName="grow px-3xl" testID={ConvertToRefundModalSelector.Picker}>
                <TransactionPickerContext transactionId={refundIncomeTransactionId} label={t`Refund`} />
                <SelectorSearchRow
                    search={search}
                    onSearchChange={handleSearchChange}
                    placeholder={t`Search expenses`}
                    testID={ConvertToRefundModalSelector.SearchInput}
                />
                <View className="-mx-3xl pt-3xl">
                    <GroupedListSectionTitle title={t`Original expense`} />
                </View>
                <LoadingContent isLoading={isLoading} containerClassName="grow shrink-0">
                    {isNotEmptyString(errorMessage) ? <TransactionPickerFailure onRetry={retry} /> : null}
                    {showEmpty ? (
                        <EmptyState
                            circleIcon={UserIconNameEnum.SearchX}
                            title={t`No matching expenses`}
                            description={t`Try a different merchant, amount, or date.`}
                        />
                    ) : null}
                    {candidates.map((candidate, index) => (
                        <TransactionPickerRow
                            key={candidate.id}
                            position={getTransactionListRowPosition(index, candidates.length)}
                            item={candidate}
                            isSelected={selectedCandidate?.id === candidate.id}
                            onPress={setSelectedCandidate}
                            testID={ConvertToRefundModalSelector.CandidateRow(candidate.id)}
                        />
                    ))}
                </LoadingContent>
            </SheetScrollView>
        </SheetSurface>
    );
};
