import { useLingui } from '@lingui/react/macro';
import { View } from 'react-native';

import { isPositiveNumber } from '@rnw-community/shared';

import { SheetSurface } from '../../../@generic/component/sheet-surface/sheet-surface';
import { SheetTitleRow } from '../../../@generic/component/sheet-title-row/sheet-title-row';
import { MORPHING_SHEET_DESTINATION_HEIGHT_RATIO } from '../../../@generic/constant/morphing-sheet-height-ratio.constant';
import { useMorphingSheetListHeight } from '../../../@generic/hook/use-morphing-sheet-list-height.hook';
import { VoiceReviewSelector } from '../../../app/voice-review.selector';
import { sumEntryAmounts } from '../../../transaction/utils/sum-entry-amounts.util';
import { useVoiceReviewActions } from '../../hook/use-voice-review-actions.hook';
import { VoiceReviewFooter } from '../voice-review-footer/voice-review-footer';
import { VoiceReviewList } from '../voice-review-list/voice-review-list';
import { VoiceReviewSaveButton } from '../voice-review-save-button/voice-review-save-button';

import type { ModalResult } from '../../../@generic/type/modal-result.type';
import type { UseVoiceReviewReturnInterface } from '../../interface/use-voice-review-return.interface';

interface Props {
    readonly review: UseVoiceReviewReturnInterface;
    readonly currencySymbol: string;
    readonly originalText: string;
    readonly accountId: number | null;
    readonly onCategoryPress: (rowId: string, categoryId: number | null) => void;
    readonly onCommit: (result: ModalResult<'/voice-review'>) => void;
}

export const VoiceReviewStep = (props: Props) => {
    const { review, currencySymbol, originalText, accountId, onCategoryPress, onCommit } = props;
    const { t } = useLingui();
    const sheetStyle = useMorphingSheetListHeight(MORPHING_SHEET_DESTINATION_HEIGHT_RATIO);
    const { rows, isSaving, canSave, hasInvalidAmounts, hasMissingCategories, saveAll } = review;
    const { handleCancel, handleReRecord, handleSave } = useVoiceReviewActions(saveAll, accountId, onCommit);
    const canSaveToAccount = canSave && isPositiveNumber(accountId);

    return (
        <View style={sheetStyle}>
            <SheetSurface
                header={<SheetTitleRow title={t`Voice notes`} onClose={handleCancel} disabled={isSaving} />}
                footer={
                    <VoiceReviewFooter
                        count={rows.length}
                        isSaving={isSaving}
                        totalAmount={sumEntryAmounts(rows)}
                        currencySymbol={currencySymbol}
                        onReRecord={handleReRecord}
                    >
                        <VoiceReviewSaveButton
                            count={rows.length}
                            canSave={canSaveToAccount}
                            hasInvalidAmounts={hasInvalidAmounts}
                            hasMissingCategories={hasMissingCategories}
                            isSaving={isSaving}
                            onSave={handleSave}
                        />
                    </VoiceReviewFooter>
                }
            >
                <View className="flex-1" testID={VoiceReviewSelector.Page} collapsable={false}>
                    <VoiceReviewList
                        review={review}
                        currencySymbol={currencySymbol}
                        originalText={originalText}
                        onCategoryPress={onCategoryPress}
                    />
                </View>
            </SheetSurface>
        </View>
    );
};
