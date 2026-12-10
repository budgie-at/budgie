import { ImpactFeedbackStyle, NotificationFeedbackType, impactAsync, notificationAsync, selectionAsync } from 'expo-haptics';

import { settingsAtom } from '../../settings/constants/settings-atoms.constant';
import { appAtomRegistry } from '../constant/app-atom-registry.constant';

const isVibrationEnabled = (): boolean => appAtomRegistry.get(settingsAtom).isVibrationEnabled;

const triggerHapticNotification = (type: NotificationFeedbackType = NotificationFeedbackType.Success): void => {
    if (isVibrationEnabled()) {
        void notificationAsync(type);
    }
};

export const triggerHapticImpact = (style: ImpactFeedbackStyle = ImpactFeedbackStyle.Medium): void => {
    if (isVibrationEnabled()) {
        void impactAsync(style);
    }
};

export const triggerHapticSelection = (): void => {
    if (isVibrationEnabled()) {
        void selectionAsync();
    }
};

const VIBRATION_HANDLERS = [triggerHapticNotification, triggerHapticImpact, triggerHapticSelection] as const;

export const useVibration = (): readonly [
    notification: (type?: NotificationFeedbackType) => void,
    impact: (style: ImpactFeedbackStyle) => void,
    selection: () => void
] => VIBRATION_HANDLERS;
