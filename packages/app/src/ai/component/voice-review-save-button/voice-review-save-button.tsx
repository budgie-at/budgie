import { useLingui } from '@lingui/react/macro';

import { EntityFormSubmitButton } from '../../../@generic/component/entity-form-submit-button/entity-form-submit-button';
import { VoiceReviewFooterSelector } from '../voice-review-footer/voice-review-footer.selector';

interface Props {
    readonly count: number;
    readonly canSave: boolean;
    readonly hasInvalidAmounts: boolean;
    readonly hasMissingCategories: boolean;
    readonly isSaving: boolean;
    readonly onSave: () => void;
}

export const VoiceReviewSaveButton = ({ count, canSave, hasInvalidAmounts, hasMissingCategories, isSaving, onSave }: Props) => {
    const { t } = useLingui();
    const validSaveLabel = t`Save ${count}`;
    const amountAwareSaveLabel = hasInvalidAmounts ? t`Enter all amounts` : validSaveLabel;
    const saveLabel = hasMissingCategories ? t`Select all categories` : amountAwareSaveLabel;

    return (
        <EntityFormSubmitButton
            label={saveLabel}
            isReady={canSave}
            isLoading={isSaving}
            onPress={onSave}
            testID={VoiceReviewFooterSelector.SaveButton}
        />
    );
};
