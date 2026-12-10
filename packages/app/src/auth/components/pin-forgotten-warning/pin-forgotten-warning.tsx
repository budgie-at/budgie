import { UserIconNameEnum } from '@budgie/contracts';
import { Trans } from '@lingui/react/macro';
import { Text } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';

import { Icon } from '../../../@generic/component/icon/icon';
import { MAX_CHROME_FONT_SIZE_MULTIPLIER } from '../../../@generic/constant/max-chrome-font-size-multiplier.constant';
import { EASE_OUT } from '../../../@generic/constant/motion.constant';
import { useIsLargeTextSize } from '../../../@generic/hook/use-is-large-text-size.hook';
import { cn } from '../../../@generic/utils/cn.util';
import { PIN_STEP_FADE_DURATION_MS } from '../../constant/pin-motion.constant';

const STEP_ENTERING = FadeIn.duration(PIN_STEP_FADE_DURATION_MS).easing(EASE_OUT);

export const PinForgottenWarning = () => {
    const isLargeText = useIsLargeTextSize();
    const paddingClassName = isLargeText ? 'px-md' : 'px-5xl';

    return (
        <Animated.View
            entering={STEP_ENTERING}
            className={cn('self-stretch flex-row items-start justify-center gap-x-sm pb-md', paddingClassName)}
        >
            <Icon icon={UserIconNameEnum.TriangleAlert} size={16} className="mt-[3px] text-warning-foreground" />
            <Text
                maxFontSizeMultiplier={MAX_CHROME_FONT_SIZE_MULTIPLIER}
                className="min-w-0 shrink text-[15px] leading-[22px] font-medium text-primary"
            >
                <Trans>A forgotten PIN can&apos;t be reset.</Trans>
            </Text>
        </Animated.View>
    );
};
