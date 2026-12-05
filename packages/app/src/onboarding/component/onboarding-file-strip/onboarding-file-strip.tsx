import { UserIconNameEnum } from '@budgie/contracts';
import { useLingui } from '@lingui/react/macro';
import { Text, View, useWindowDimensions } from 'react-native';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';

import { isDefined } from '@rnw-community/shared';

import { FileChip } from '../../../@generic/component/file-chip/file-chip';
import { Icon } from '../../../@generic/component/icon/icon';
import { MAX_FONT_SIZE_MULTIPLIER } from '../../../@generic/constant/max-font-size-multiplier.constant';
import { EASE_OUT } from '../../../@generic/constant/motion.constant';
import { DB_NAME } from '../../../@generic/drizzle/constant/db-name.constant';
import { useReducedMotion } from '../../../@generic/hook/use-reduced-motion.hook';
import { cn } from '../../../@generic/utils/cn.util';
import { OnboardingFileLockEnum } from '../../enum/onboarding-file-lock.enum';

import { OnboardingFileStripSelector } from './onboarding-file-strip.selector';

const STATE_ENTER_DURATION = 180;
const STATE_EXIT_DURATION = 90;
const STATE_ENTER_DELAY = 60;
const STATE_LINE_HEIGHT = 18;

const LOCK_ICON: Record<OnboardingFileLockEnum, UserIconNameEnum> = {
    [OnboardingFileLockEnum.OPEN]: UserIconNameEnum.LockOpen,
    [OnboardingFileLockEnum.PHONE]: UserIconNameEnum.Smartphone,
    [OnboardingFileLockEnum.SEALED]: UserIconNameEnum.Lock
};

const LOCK_COLOR_CLASS_NAME: Record<OnboardingFileLockEnum, string> = {
    [OnboardingFileLockEnum.OPEN]: 'text-secondary-foreground',
    [OnboardingFileLockEnum.PHONE]: 'text-secondary-foreground',
    [OnboardingFileLockEnum.SEALED]: 'text-primary'
};

interface Props {
    readonly state: string;
    readonly lock: OnboardingFileLockEnum;
    readonly detail?: string;
}

export const OnboardingFileStrip = ({ state, lock, detail }: Props) => {
    const { t } = useLingui();
    const reducedMotion = useReducedMotion();
    const { fontScale } = useWindowDimensions();

    const stateEntering = FadeIn.duration(reducedMotion ? 0 : STATE_ENTER_DURATION)
        .easing(EASE_OUT)
        .delay(reducedMotion ? 0 : STATE_ENTER_DELAY);
    const stateExiting = FadeOut.duration(reducedMotion ? 0 : STATE_EXIT_DURATION).easing(EASE_OUT);
    const stateColorClassName = LOCK_COLOR_CLASS_NAME[lock];
    const stateIcon = LOCK_ICON[lock];
    const lineStyle = { height: STATE_LINE_HEIGHT * Math.min(fontScale, MAX_FONT_SIZE_MULTIPLIER) };
    const accessibleState = isDefined(detail) ? `${state} · ${detail}` : state;

    return (
        <FileChip
            testID={OnboardingFileStripSelector.Root}
            icon={UserIconNameEnum.Database}
            name={DB_NAME}
            accessibilityLabel={t`Your data: ${accessibleState}`}
        >
            <Animated.View
                key={state}
                entering={stateEntering}
                exiting={stateExiting}
                style={lineStyle}
                className="min-w-0 flex-1 flex-row flex-wrap items-center justify-end overflow-hidden"
            >
                <View className="shrink flex-row items-center gap-x-xs">
                    <Icon icon={stateIcon} size={14} className={stateColorClassName} />
                    <Text
                        numberOfLines={1}
                        maxFontSizeMultiplier={MAX_FONT_SIZE_MULTIPLIER}
                        testID={OnboardingFileStripSelector.State}
                        className={cn('shrink text-[13px] leading-[18px]', stateColorClassName)}
                    >
                        {state}
                    </Text>
                </View>
                {isDefined(detail) ? (
                    <Text
                        numberOfLines={1}
                        maxFontSizeMultiplier={MAX_FONT_SIZE_MULTIPLIER}
                        className={cn('text-[13px] leading-[18px]', stateColorClassName)}
                    >
                        {` · ${detail}`}
                    </Text>
                ) : null}
            </Animated.View>
        </FileChip>
    );
};
