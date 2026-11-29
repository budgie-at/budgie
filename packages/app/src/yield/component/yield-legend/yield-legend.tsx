import { useLingui } from '@lingui/react/macro';
import * as AsyncResult from 'effect/reactivity/AsyncResult';
import { router } from 'expo-router';
import { use } from 'react';
import { View } from 'react-native';

import { isDefined } from '@rnw-community/shared';

import { useLiveAtomValue } from '../../../@generic/hook/use-live-atom-value.hook';
import { yieldSummaryFamily } from '../../constant/yield-summary-family-atom.constant';
import { YieldScreenContext } from '../../context/yield-screen.context';
import { YieldSelectionContext } from '../../context/yield-selection.context';
import { PassiveIncomeSelector } from '../../selector/passive-income.selector';
import { YieldLegendRow } from '../yield-legend-row/yield-legend-row';

import type { YieldGroupEnum } from '@budgie/market';

const MIN_GROUPS = 2;

export const YieldLegend = () => {
    const { t } = useLingui();
    const { screenKey } = use(YieldScreenContext);
    const { selectedIndex, cancelScrub } = use(YieldSelectionContext);
    const summary = AsyncResult.getOrElse(useLiveAtomValue(yieldSummaryFamily(screenKey.key)), () => null);

    const handlePress = (group: YieldGroupEnum) => {
        cancelScrub();
        router.setParams({ group: screenKey.key.group === group ? '' : group });
    };

    const bucket = isDefined(selectedIndex) ? summary?.buckets.at(selectedIndex) : null;
    const groups = summary?.groups ?? [];

    if (groups.length < MIN_GROUPS) {
        return null;
    }

    return (
        <View accessibilityLabel={t`Passive income by kind`} testID={PassiveIncomeSelector.Legend}>
            {groups.map(({ group, total }) => (
                <YieldLegendRow key={group} group={group} total={bucket?.amounts[group] ?? total} onPress={handlePress} />
            ))}
        </View>
    );
};
