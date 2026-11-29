import { useAtomValue } from '@effect/atom-react/Hooks';
import { useLingui } from '@lingui/react/macro';
import { Text, View } from 'react-native';

import { MAX_FONT_SIZE_MULTIPLIER } from '../../../@generic/constant/max-font-size-multiplier.constant';
import { AiDownloadStatusCard } from '../../../ai/component/ai-download-status-card/ai-download-status-card';
import { aiModelDownloadSummaryAtom } from '../../../ai/constant/ai-model-download-summary-atom.constant';
import { AiModelDownloadStatusEnum } from '../../../ai/enum/ai-model-download-status.enum';
import { useAiModelDownloadAmounts } from '../../../ai/hook/use-ai-model-download-amounts.hook';
import { AiProgressBar } from '../../../settings/components/ai-progress-bar/ai-progress-bar';
import { FinanceChatSelector } from '../../selector/finance-chat.selector';
import { FinanceChatUseAppleButton } from '../finance-chat-use-apple-button/finance-chat-use-apple-button';

export const FinanceChatDownloadCard = () => {
    const { t } = useLingui();
    const { status, percent } = useAtomValue(aiModelDownloadSummaryAtom);
    const { remaining } = useAiModelDownloadAmounts();
    const isDownloading = status === AiModelDownloadStatusEnum.DOWNLOADING;
    const message = isDownloading
        ? t`Budgie Lite is downloading: ${remaining} GB left. You can ask as soon as it’s done.`
        : t`Budgie Lite needs a one-time ${remaining} GB download. After that it works fully on your phone.`;

    return (
        <View className="gap-y-[12px] px-5xl py-[12px]" testID={FinanceChatSelector.DownloadCard}>
            <Text className="text-primary text-[15px]" maxFontSizeMultiplier={MAX_FONT_SIZE_MULTIPLIER}>
                {message}
            </Text>
            {isDownloading ? <AiProgressBar progress={percent} /> : <AiDownloadStatusCard />}
            <View className="items-start">
                <FinanceChatUseAppleButton />
            </View>
        </View>
    );
};
