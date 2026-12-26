import { UserIconNameEnum } from '@budgie/contracts';
import { View } from 'react-native';

import { Icon } from '../../../@generic/component/icon/icon';
import { useIsAccessibilityTextSize } from '../../../@generic/hook/use-is-accessibility-text-size.hook';

interface Props {
    readonly isSelected: boolean;
    readonly isSelectable: boolean;
}

const ACCESSORY_SIZE = 18;
const ACCESSIBILITY_ACCESSORY_SIZE = 28;

export const YieldFilterAccessory = ({ isSelected, isSelectable }: Props) => {
    const isAccessibilityText = useIsAccessibilityTextSize();

    const size = isAccessibilityText ? ACCESSIBILITY_ACCESSORY_SIZE : ACCESSORY_SIZE;
    const style = { width: size };
    const icon = isSelected ? UserIconNameEnum.CircleCheck : UserIconNameEnum.Circle;
    const className = isSelected ? 'text-primary' : 'text-secondary-foreground/80';

    return <View style={style}>{isSelectable ? <Icon icon={icon} size={size} className={className} /> : null}</View>;
};
