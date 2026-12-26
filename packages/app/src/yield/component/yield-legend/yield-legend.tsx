import { useLingui } from '@lingui/react/macro';
import { router } from 'expo-router';
import { use } from 'react';
import { View } from 'react-native';

import { isDefined } from '@rnw-community/shared';

import { MILLION } from '../../../i18n/constant/compact-thresholds.constant';
import { YieldScreenContext } from '../../context/yield-screen.context';
import { YieldSelectionContext } from '../../context/yield-selection.context';
import { useYieldLegendRows } from '../../hook/use-yield-legend-rows.hook';
import { PassiveIncomeSelector } from '../../selector/passive-income.selector';
import { YieldLegendRow } from '../yield-legend-row/yield-legend-row';

import type { YieldGroupEnum } from '@budgie/market';

export const YieldLegend = () => {
    const { t } = useLingui();
    const { screenKey, requestedKey } = use(YieldScreenContext);
    const { cancelScrub } = use(YieldSelectionContext);
    const sharedRows = useYieldLegendRows();

    const handlePress = (group: YieldGroupEnum) => {
        cancelScrub();
        router.setParams({ group: requestedKey.group === group ? '' : group });
    };

    if (isDefined(screenKey.scopeId) && sharedRows.length === 1) {
        return null;
    }

    const isCompact = Math.max(...sharedRows.map(row => row.total)) >= MILLION;

    return (
        <View className="-mx-[12px]" accessibilityLabel={t`Passive income by kind`} testID={PassiveIncomeSelector.Legend}>
            {sharedRows.map(({ group, total, share }) => (
                <YieldLegendRow key={group} group={group} total={total} share={share} isCompact={isCompact} onPress={handlePress} />
            ))}
        </View>
    );
};
