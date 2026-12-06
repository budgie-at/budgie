import { useLingui } from '@lingui/react/macro';

import { GroupedListRow } from '../../../@generic/component/grouped-list-row/grouped-list-row';
import { HapticPressable } from '../../../@generic/component/haptic-pressable/haptic-pressable';
import { SelectionCheckCircle } from '../../../@generic/component/selection-check-circle/selection-check-circle';
import { HapticPressFeedbackEnum } from '../../../@generic/enum/haptic-press-feedback.enum';
import { getAccountIdentityLabel } from '../../utils/get-account-identity-label.util';

import { SyncAccountRowSelector } from './sync-account-row.selector';

import type { SyncAccountPreviewInterface } from '@budgie/sync';
import type { ReactNode } from 'react';

interface Props {
    readonly preview: Pick<SyncAccountPreviewInterface, 'externalId' | 'title' | 'currencyCode' | 'iban' | 'hasSync'>;
    readonly logo: ReactNode;
    readonly isSelected: boolean;
    readonly onToggle: (externalId: string) => void;
}

export const SyncAccountRow = ({ preview, logo, isSelected, onToggle }: Props) => {
    const { t } = useLingui();

    const subtitle = preview.hasSync ? t`Already syncing` : getAccountIdentityLabel(preview.currencyCode, preview.iban);
    const accessibilityLabel = `${preview.title}, ${subtitle}`;
    const accessibilityState = { checked: isSelected };
    const handlePress = () => void onToggle(preview.externalId);

    return (
        <HapticPressable
            pressedScale={1}
            pressFeedback={HapticPressFeedbackEnum.SELECTION}
            testID={SyncAccountRowSelector.Row(preview.title)}
            onPress={handlePress}
            accessibilityRole="checkbox"
            accessibilityLabel={accessibilityLabel}
            accessibilityState={accessibilityState}
            className="active:opacity-70"
        >
            <GroupedListRow
                left={logo}
                title={preview.title}
                subtitle={subtitle}
                right={<SelectionCheckCircle isSelected={isSelected} />}
            />
        </HapticPressable>
    );
};
