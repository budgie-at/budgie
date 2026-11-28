import { Trans } from '@lingui/react/macro';
import { Text, View } from 'react-native';

import { MAX_FONT_SIZE_MULTIPLIER } from '../../../@generic/constant/max-font-size-multiplier.constant';
import { AiDownloadStatusCard } from '../../../ai/component/ai-download-status-card/ai-download-status-card';
import { FinanceChatSelector } from '../../selector/finance-chat.selector';

export const FinanceChatDownloadCard = () => (
    <View className="gap-y-[8px] px-5xl py-[12px]" testID={FinanceChatSelector.DownloadCard}>
        <Text className="text-primary text-[15px]" maxFontSizeMultiplier={MAX_FONT_SIZE_MULTIPLIER}>
            <Trans>Ask Budgie needs a one-time download. After that it works fully on your phone.</Trans>
        </Text>
        <AiDownloadStatusCard />
    </View>
);
