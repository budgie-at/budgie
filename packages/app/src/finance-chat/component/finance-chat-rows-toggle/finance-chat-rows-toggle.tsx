import { plural } from '@lingui/core/macro';
import { useLingui } from '@lingui/react/macro';

import { isPositiveNumber } from '@rnw-community/shared';

import { Button } from '../../../@generic/component/button/button';
import { FINANCE_CHAT_MAX_FONT_SIZE_MULTIPLIER } from '../../constant/finance-chat-max-font-size-multiplier.constant';
import { FinanceChatSelector } from '../../selector/finance-chat.selector';

interface Props {
    readonly hiddenCount: number;
    readonly isExpanded: boolean;
    readonly onToggle: () => void;
}

export const FinanceChatRowsToggle = ({ hiddenCount, isExpanded, onToggle }: Props) => {
    const { t } = useLingui();
    const toggleLabel = isExpanded ? t`Show less` : t({ message: plural(hiddenCount, { one: 'Show # more', other: 'Show # more' }) });
    const toggleTestID = isExpanded ? FinanceChatSelector.ShowLess : FinanceChatSelector.ShowMore;
    const accessibilityState = { expanded: isExpanded };

    if (!isPositiveNumber(hiddenCount)) {
        return null;
    }

    return (
        <Button
            variant="default"
            className="min-h-[44px] border-0 bg-transparent py-md"
            content={toggleLabel}
            maxFontSizeMultiplier={FINANCE_CHAT_MAX_FONT_SIZE_MULTIPLIER}
            accessibilityState={accessibilityState}
            testID={toggleTestID}
            onPress={onToggle}
        />
    );
};
