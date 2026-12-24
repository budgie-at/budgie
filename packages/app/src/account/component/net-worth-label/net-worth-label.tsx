import { Trans } from '@lingui/react/macro';
import { Text } from 'react-native';

import { MAX_FONT_SIZE_MULTIPLIER } from '../../../@generic/constant/max-font-size-multiplier.constant';

export const NetWorthLabel = () => (
    <Text
        maxFontSizeMultiplier={MAX_FONT_SIZE_MULTIPLIER}
        numberOfLines={1}
        className="shrink text-[15px] font-medium text-secondary-foreground"
    >
        <Trans>Net worth</Trans>
    </Text>
);
