import { useLingui } from '@lingui/react/macro';
import { router } from 'expo-router';

import { HapticPressable } from '../../../@generic/component/haptic-pressable/haptic-pressable';

import type { ReactNode } from 'react';

interface Props {
    readonly accessibilityLabel: string;
    readonly testID: string;
    readonly className: string;
    readonly children: ReactNode;
}

export const NetWorthWealthButton = ({ accessibilityLabel, testID, className, children }: Props) => {
    const { t } = useLingui();

    const handlePress = () => void router.push('/wealth');

    return (
        <HapticPressable
            accessibilityRole="button"
            accessibilityLabel={accessibilityLabel}
            accessibilityHint={t`Shows net worth history`}
            testID={testID}
            className={className}
            onPress={handlePress}
        >
            {children}
        </HapticPressable>
    );
};
