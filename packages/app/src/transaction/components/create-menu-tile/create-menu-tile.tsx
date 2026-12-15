import { HapticPressable } from '../../../@generic/component/haptic-pressable/haptic-pressable';
import { createMenuButtonAccessibility } from '../../utils/create-menu-button-accessibility.util';
import { CreateMenuTileContent } from '../create-menu-tile-content/create-menu-tile-content';

import type { CreateMenuItemPropsInterface } from '../../interface/create-menu-item-props.interface';
import type { Ref } from 'react';
import type { View } from 'react-native';

const HIT_SLOP = 4;

interface Props extends CreateMenuItemPropsInterface {
    readonly ref?: Ref<View>;
}

export const CreateMenuTile = ({ icon, label, testID, onPress, ref }: Props) => (
    <HapticPressable
        ref={ref}
        className="flex-1"
        collapsable={false}
        hitSlop={HIT_SLOP}
        onPress={onPress}
        testID={testID}
        {...createMenuButtonAccessibility(label)}
    >
        <CreateMenuTileContent icon={icon} label={label} testID={testID} />
    </HapticPressable>
);
