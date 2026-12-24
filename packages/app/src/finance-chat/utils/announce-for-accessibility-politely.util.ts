import { AccessibilityInfo, Platform } from 'react-native';

export const announceForAccessibilityPolitely = (message: string): void => {
    if (Platform.OS === 'ios') {
        AccessibilityInfo.announceForAccessibilityWithOptions(message, { queue: true });

        return;
    }

    AccessibilityInfo.announceForAccessibility(message);
};
