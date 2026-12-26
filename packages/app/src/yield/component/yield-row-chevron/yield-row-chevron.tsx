import { UserIconNameEnum } from '@budgie/contracts';

import { Icon } from '../../../@generic/component/icon/icon';
import { useIsAccessibilityTextSize } from '../../../@generic/hook/use-is-accessibility-text-size.hook';

const CHEVRON_SIZE = 13;
const ACCESSIBILITY_CHEVRON_SIZE = 22;

export const YieldRowChevron = () => {
    const isAccessibilityText = useIsAccessibilityTextSize();
    const size = isAccessibilityText ? ACCESSIBILITY_CHEVRON_SIZE : CHEVRON_SIZE;

    return <Icon icon={UserIconNameEnum.ChevronRight} size={size} className="text-secondary-foreground/60" />;
};
