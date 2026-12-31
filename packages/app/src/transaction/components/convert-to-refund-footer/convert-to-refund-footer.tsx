import { useLingui } from '@lingui/react/macro';

import { isDefined } from '@rnw-community/shared';

import { EntityFormSubmitButton } from '../../../@generic/component/entity-form-submit-button/entity-form-submit-button';
import { ConvertToRefundModalSelector } from '../../../app/convert-to-refund-modal.selector';

import type { TransactionPickerItemInterface } from '../../interface/transaction-picker-item.interface';

interface Props {
    readonly selectedCandidate: TransactionPickerItemInterface | null;
    readonly showRevert: boolean;
    readonly onConvert: () => void;
    readonly isConverting: boolean;
    readonly onRevert: () => void;
}

export const ConvertToRefundFooter = ({ selectedCandidate, showRevert, onConvert, onRevert, isConverting }: Props) => {
    const { t } = useLingui();
    const label = showRevert ? t`Undo Refund` : t`Link refund`;
    const onPress = showRevert ? onRevert : onConvert;
    const isReady = showRevert || isDefined(selectedCandidate);
    const testID = showRevert ? ConvertToRefundModalSelector.RevertButton : ConvertToRefundModalSelector.ConvertButton;

    return <EntityFormSubmitButton label={label} isReady={isReady} isLoading={isConverting} onPress={onPress} testID={testID} />;
};
