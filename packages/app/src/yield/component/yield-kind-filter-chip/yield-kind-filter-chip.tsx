import { useLingui } from '@lingui/react/macro';
import { router } from 'expo-router';
import { use } from 'react';
import { View } from 'react-native';

import { cn } from '../../../@generic/utils/cn.util';
import { testID } from '../../../@generic/utils/test-id.util';
import { YIELD_GROUP_LABEL } from '../../constant/yield-group-label.constant';
import { YieldSelectionContext } from '../../context/yield-selection.context';
import { useYieldGroupColor } from '../../hook/use-yield-group-color.hook';
import { PassiveIncomeSelector } from '../../selector/passive-income.selector';
import { YieldFilterChip } from '../yield-filter-chip/yield-filter-chip';

import type { YieldGroupEnum } from '@budgie/market';

interface Props {
    readonly group: YieldGroupEnum;
    readonly testIDSuffix?: string;
}

export const YieldKindFilterChip = ({ group, testIDSuffix }: Props) => {
    const { t } = useLingui();
    const { cancelScrub } = use(YieldSelectionContext);
    const { background } = useYieldGroupColor(group);

    const label = t(YIELD_GROUP_LABEL[group]);
    const handleClear = () => {
        cancelScrub();
        router.setParams({ group: '' });
    };

    return (
        <YieldFilterChip
            label={label}
            leading={<View className={cn('size-[8px] rounded-full', background)} />}
            onPress={handleClear}
            {...testID(PassiveIncomeSelector.ClearFilter, 'kind', testIDSuffix)}
        />
    );
};
