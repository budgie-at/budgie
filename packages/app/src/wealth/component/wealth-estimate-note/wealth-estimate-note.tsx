import { Trans } from '@lingui/react/macro';
import { Text } from 'react-native';

import { TITLE_MAX_FONT_SIZE_MULTIPLIER } from '../../../@generic/constant/title-max-font-size-multiplier.constant';

export const WealthEstimateNote = () => (
    <Text
        className="text-secondary-foreground pt-md text-[13px] leading-[18px]"
        numberOfLines={3}
        maxFontSizeMultiplier={TITLE_MAX_FONT_SIZE_MULTIPLIER}
    >
        <Trans>Faded stretches use estimated prices or rates.</Trans>
    </Text>
);
