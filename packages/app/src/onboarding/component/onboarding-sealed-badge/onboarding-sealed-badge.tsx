import { UserIconNameEnum } from '@budgie/contracts';
import { useLingui } from '@lingui/react/macro';
import { useEffect, useEffectEvent } from 'react';
import { AccessibilityInfo } from 'react-native';
import Animated, { FadeIn, ZoomIn } from 'react-native-reanimated';

import { Icon } from '../../../@generic/component/icon/icon';
import { EASE_OUT } from '../../../@generic/constant/motion.constant';
import { useReducedMotion } from '../../../@generic/hook/use-reduced-motion.hook';
import { useVibration } from '../../../@generic/hook/use-vibration.hook';

const SEAL_FADE_DURATION = 240;
const SEAL_ZOOM_DURATION = 500;
const SEAL_ZOOM_DAMPING_RATIO = 0.7;
const SEAL_ZOOM_START_SCALE = 0.6;

export const OnboardingSealedBadge = () => {
    const { t } = useLingui();
    const reducedMotion = useReducedMotion();
    const [hapticNotification] = useVibration();

    const ringEntering = reducedMotion ? FadeIn : FadeIn.duration(SEAL_FADE_DURATION).easing(EASE_OUT);
    const lockEntering = reducedMotion
        ? FadeIn
        : ZoomIn.springify()
              .duration(SEAL_ZOOM_DURATION)
              .dampingRatio(SEAL_ZOOM_DAMPING_RATIO)
              .withInitialValues({ transform: [{ scale: SEAL_ZOOM_START_SCALE }] });

    const signalSealed = useEffectEvent(() => {
        hapticNotification();
        AccessibilityInfo.announceForAccessibility(t`Sealed. Only your PIN opens this file.`);
    });

    useEffect(() => {
        signalSealed();
    }, []);

    return (
        <Animated.View
            entering={ringEntering}
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            className="size-[120px] items-center justify-center rounded-full border border-primary/12"
        >
            <Animated.View entering={lockEntering} className="size-[80px] items-center justify-center rounded-full bg-primary">
                <Icon icon={UserIconNameEnum.LockKeyhole} size={38} strokeWidth={1.75} className="text-primary-reverse" />
            </Animated.View>
        </Animated.View>
    );
};
