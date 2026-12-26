import { router } from 'expo-router';
import { View } from 'react-native';

import { isDefined, isNotEmptyString } from '@rnw-community/shared';

import { testID } from '../../../@generic/utils/test-id.util';
import { useYieldScopePosition } from '../../hook/use-yield-scope-position.hook';
import { useYieldScopeTitle } from '../../hook/use-yield-scope-title.hook';
import { PassiveIncomeSelector } from '../../selector/passive-income.selector';
import { YieldFilterChip } from '../yield-filter-chip/yield-filter-chip';
import { YieldPositionIcon } from '../yield-position-icon/yield-position-icon';

const AVATAR_SIZE = 16;
const SOURCE_SIZE = 36;
const SCALED_STYLE = {
    width: SOURCE_SIZE,
    height: SOURCE_SIZE,
    margin: (AVATAR_SIZE - SOURCE_SIZE) / 2,
    transform: [{ scale: AVATAR_SIZE / SOURCE_SIZE }]
};

interface Props {
    readonly testIDSuffix?: string;
}

export const YieldScopeFilterChip = ({ testIDSuffix }: Props) => {
    const scopeTitle = useYieldScopeTitle();
    const position = useYieldScopePosition();

    const avatar = isDefined(position) ? (
        <View className="size-[16px]" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            <View style={SCALED_STYLE}>
                <YieldPositionIcon position={position} />
            </View>
        </View>
    ) : null;

    const handleClear = () => void router.setParams({ position: '', instrument: '', focus: '' });

    if (!isNotEmptyString(scopeTitle)) {
        return null;
    }

    return (
        <YieldFilterChip
            label={scopeTitle}
            leading={avatar}
            onPress={handleClear}
            labelTestID={testID(PassiveIncomeSelector.Subtitle, testIDSuffix).testID}
            {...testID(PassiveIncomeSelector.ClearFilter, testIDSuffix)}
        />
    );
};
