import { Trans } from '@lingui/react/macro';
import { use } from 'react';
import { Text } from 'react-native';
import Animated, { useAnimatedProps } from 'react-native-reanimated';

import { useCollapsibleHeaderScroll } from '@rnw-community/react-native-collapsible-header';
import { useScreenChrome } from '@rnw-community/react-native-screen-chrome';
import { isDefined } from '@rnw-community/shared';

import { CHROME_TITLE_TEXT_PROPS } from '../../../@generic/constant/chrome-title-text-props.constant';
import { YieldScreenContext } from '../../context/yield-screen.context';
import { YieldKindFilterChip } from '../yield-kind-filter-chip/yield-kind-filter-chip';
import { YieldScopeFilterChip } from '../yield-scope-filter-chip/yield-scope-filter-chip';

const TEST_ID_SUFFIX = 'collapsed';

export const YieldCollapsedTitle = () => {
    const { screenKey } = use(YieldScreenContext);
    const { config } = useScreenChrome();
    const { scrollY } = useCollapsibleHeaderScroll();

    const animatedProps = useAnimatedProps(() => ({
        pointerEvents: scrollY.get() >= config.smallTitleStart ? ('box-none' as const) : ('none' as const)
    }));

    const { group } = screenKey.key;

    if (!isDefined(screenKey.scopeId) && !isDefined(group)) {
        return (
            <Text className="text-center text-lg font-semibold text-primary" {...CHROME_TITLE_TEXT_PROPS}>
                <Trans>Passive income</Trans>
            </Text>
        );
    }

    return (
        <Animated.View className="max-w-full flex-row items-center gap-x-sm" animatedProps={animatedProps}>
            {isDefined(screenKey.scopeId) ? <YieldScopeFilterChip testIDSuffix={TEST_ID_SUFFIX} /> : null}
            {isDefined(group) ? <YieldKindFilterChip group={group} testIDSuffix={TEST_ID_SUFFIX} /> : null}
        </Animated.View>
    );
};
