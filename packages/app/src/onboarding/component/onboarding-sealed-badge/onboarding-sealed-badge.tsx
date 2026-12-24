import { UserIconNameEnum } from '@budgie/contracts';
import { useLingui } from '@lingui/react/macro';
import { useEffect, useEffectEvent } from 'react';
import { AccessibilityInfo } from 'react-native';
import Animated, { FadeIn, ZoomIn } from 'react-native-reanimated';

import { Icon } from '../../../@generic/component/icon/icon';
import { useReducedMotion } from '../../../@generic/hook/use-reduced-motion.hook';
import { useVibration } from '../../../@generic/hook/use-vibration.hook';

const SEAL_ZOOM_DURATION = 500;
const SEAL_ZOOM_DAMPING_RATIO = 0.7;
const SEAL_ZOOM_START_SCALE = 0.6;

export const OnboardingSealedBadge = () => {
    const { t } = useLingui();
    const reducedMotion = useReducedMotion();
    const [hapticNotification] = useVibration();

    const lockEntering = reducedMotion
        ? FadeIn
        : ZoomIn.springify()
              .duration(SEAL_ZOOM_DURATION)
              .dampingRatio(SEAL_ZOOM_DAMPING_RATIO)
              .withInitialValues({ transform: [{ scale: SEAL_ZOOM_START_SCALE }] });

    const signalSealed = useEffectEvent(() => {
        hapticNotification();
        AccessibilityInfo.announceForAccessibility(t`Your PIN is set. Your entries are encrypted.`);
    });

    useEffect(() => {
        signalSealed();
    }, []);

    return (
        <Animated.View
            entering={lockEntering}
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            className="size-[48px] items-center justify-center rounded-full bg-positive-action"
        >
            <Icon icon={UserIconNameEnum.LockKeyhole} size={24} strokeWidth={2} className="text-positive-action-foreground" />
        </Animated.View>
    );
};
