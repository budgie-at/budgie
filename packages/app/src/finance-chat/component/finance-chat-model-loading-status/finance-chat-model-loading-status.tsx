import { Trans } from '@lingui/react/macro';
import { ActivityIndicator, Text, View } from 'react-native';

import { MAX_FONT_SIZE_MULTIPLIER } from '../../../@generic/constant/max-font-size-multiplier.constant';
import { FinanceChatSelector } from '../../selector/finance-chat.selector';

export const FinanceChatModelLoadingStatus = () => (
    <View
        className="absolute inset-0 flex-row items-center justify-center gap-x-[10px] px-5xl"
        accessibilityLiveRegion="polite"
        testID={FinanceChatSelector.ModelLoadingStatus}
    >
        <ActivityIndicator size="small" />
        <Text className="text-secondary-foreground shrink text-[15px]" maxFontSizeMultiplier={MAX_FONT_SIZE_MULTIPLIER}>
            <Trans>Getting Budgie Lite ready…</Trans>
        </Text>
    </View>
);
