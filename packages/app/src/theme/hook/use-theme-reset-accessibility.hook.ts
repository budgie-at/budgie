import { useLingui } from '@lingui/react/macro';

import type { AccessibilityActionEvent } from 'react-native';

export const useThemeResetAccessibility = (label: string, isOverridden: boolean, onReset: () => void) => {
    const { t } = useLingui();

    return {
        accessibilityActions: isOverridden ? [{ name: 'reset', label: t`Reset ${label}` }] : [],
        onAccessibilityAction: (event: AccessibilityActionEvent) => {
            if (event.nativeEvent.actionName === 'reset') {
                onReset();
            }
        }
    };
};
