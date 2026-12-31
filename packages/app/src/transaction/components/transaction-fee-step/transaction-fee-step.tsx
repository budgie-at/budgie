import { UserIconNameEnum } from '@budgie/contracts';
import { t } from '@lingui/core/macro';
import { TextInput, View } from 'react-native';

import { isDefined, isPositiveNumber } from '@rnw-community/shared';

import { EntityFormSubmitButton } from '../../../@generic/component/entity-form-submit-button/entity-form-submit-button';
import { GroupedListSection } from '../../../@generic/component/grouped-list-section/grouped-list-section';
import { ScrollableSheetCard } from '../../../@generic/component/scrollable-sheet-card/scrollable-sheet-card';
import { SheetTitleRow } from '../../../@generic/component/sheet-title-row/sheet-title-row';
import { MORPHING_SHEET_DESTINATION_HEIGHT_RATIO } from '../../../@generic/constant/morphing-sheet-height-ratio.constant';
import { useMorphingSheetDismiss } from '../../../@generic/context/morphing-sheet.context';
import { SplitEntryRow } from '../split-entry-row/split-entry-row';
import { TransactionFeeModalContentSelector } from '../transaction-fee-modal-content/transaction-fee-modal-content.selector';
import { TransactionFeeRemoveButton } from '../transaction-fee-remove-button/transaction-fee-remove-button';

import type { ModalResult } from '../../../@generic/type/modal-result.type';
import type { TransactionEntryCreateInputInterface } from '@budgie/contracts';
import type { Ref } from 'react';

interface Props {
    readonly feeEntry: TransactionEntryCreateInputInterface;
    readonly currencySymbol: string;
    readonly isExisting: boolean;
    readonly amountRef: Ref<TextInput>;
    readonly onAmountChange: (amount: number) => void;
    readonly onCategoryPress: () => void;
    readonly onConfirm: (result: ModalResult<'/transaction-fee'>) => void;
    readonly onDone?: () => void;
}

const ROW_INDEX = 0;

export const TransactionFeeStep = (props: Props) => {
    const { feeEntry, currencySymbol, isExisting, amountRef, onAmountChange, onCategoryPress, onConfirm, onDone } = props;
    const dismiss = useMorphingSheetDismiss();
    const handleDone = onDone ?? dismiss;
    const closeIcon = isDefined(onDone) ? UserIconNameEnum.ChevronLeft : UserIconNameEnum.X;
    const closeLabel = isDefined(onDone) ? t`Back` : t`Close`;

    const canSave = isPositiveNumber(feeEntry.categoryId) && isPositiveNumber(feeEntry.amount);

    const handleConfirm = () => {
        onConfirm([feeEntry]);
        handleDone();
    };

    const handleRemoveConfirmed = () => {
        onConfirm([]);
        handleDone();
    };

    return (
        <ScrollableSheetCard
            header={<SheetTitleRow title={t`Fee`} closeIcon={closeIcon} closeLabel={closeLabel} onClose={handleDone} />}
            ratio={MORPHING_SHEET_DESTINATION_HEIGHT_RATIO}
            contentClassName="px-3xl"
            footer={
                <View className="flex-row items-center gap-x-md">
                    {isExisting ? <TransactionFeeRemoveButton onRemove={handleRemoveConfirmed} /> : null}

                    <View className="flex-1">
                        <EntityFormSubmitButton
                            label={t`Save fee`}
                            isReady={canSave}
                            onPress={handleConfirm}
                            testID={TransactionFeeModalContentSelector.SaveButton}
                        />
                    </View>
                </View>
            }
        >
            <GroupedListSection>
                <SplitEntryRow
                    index={ROW_INDEX}
                    entry={feeEntry}
                    currencySymbol={currencySymbol}
                    amountRef={amountRef}
                    onAmountChange={onAmountChange}
                    onCategoryPress={onCategoryPress}
                />
            </GroupedListSection>
        </ScrollableSheetCard>
    );
};
