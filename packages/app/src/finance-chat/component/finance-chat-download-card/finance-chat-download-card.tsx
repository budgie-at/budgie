import { useAtomValue } from '@effect/atom-react/Hooks';
import { Trans } from '@lingui/react/macro';
import { Text, View } from 'react-native';

import { useFormatGigabytes } from '../../../@generic/hook/use-format-gigabytes.hook';
import { AiDownloadStatusCard } from '../../../ai/component/ai-download-status-card/ai-download-status-card';
import { aiModelDownloadSummaryAtom } from '../../../ai/constant/ai-model-download-summary-atom.constant';
import { aiModelDownloadSnapshotAtom } from '../../../ai/constant/ai-snapshot-atoms.constant';
import { AiModelDownloadStatusEnum } from '../../../ai/enum/ai-model-download-status.enum';
import { AiSubsystemNameEnum } from '../../../ai/enum/ai-subsystem-name.enum';
import { sumAiModelDownloadBytes } from '../../../ai/utils/sum-ai-model-download-bytes.util';
import { AiProgressBar } from '../../../settings/components/ai-progress-bar/ai-progress-bar';
import { FINANCE_CHAT_MAX_FONT_SIZE_MULTIPLIER } from '../../constant/finance-chat-max-font-size-multiplier.constant';
import { FinanceChatSelector } from '../../selector/finance-chat.selector';
import { FinanceChatUseAppleButton } from '../finance-chat-use-apple-button/finance-chat-use-apple-button';

const FULL_PERCENT = 100;

export const FinanceChatDownloadCard = () => {
    const { status } = useAtomValue(aiModelDownloadSummaryAtom);
    const formatGigabytes = useFormatGigabytes();
    const chatModel = useAtomValue(aiModelDownloadSnapshotAtom, snapshot => snapshot.models[AiSubsystemNameEnum.CHAT]);
    const { downloadedBytes, totalBytes, ratio } = sumAiModelDownloadBytes([chatModel]);
    const downloaded = formatGigabytes(downloadedBytes);
    const total = formatGigabytes(totalBytes);
    const percent = Math.floor(ratio * FULL_PERCENT);
    const isDownloading = status === AiModelDownloadStatusEnum.DOWNLOADING;

    return (
        <View className="gap-y-[10px] px-5xl pt-[8px]" testID={FinanceChatSelector.DownloadCard}>
            {isDownloading ? (
                <View className="gap-y-[8px]">
                    <View className="flex-row items-center justify-between gap-x-[8px]">
                        <Text
                            className="text-primary shrink text-[13px] font-medium"
                            maxFontSizeMultiplier={FINANCE_CHAT_MAX_FONT_SIZE_MULTIPLIER}
                        >
                            <Trans>Downloading Budgie Lite</Trans>
                        </Text>
                        <Text
                            className="text-secondary-foreground text-[13px] tabular-nums"
                            maxFontSizeMultiplier={FINANCE_CHAT_MAX_FONT_SIZE_MULTIPLIER}
                        >
                            <Trans>
                                {downloaded} of {total} GB
                            </Trans>
                        </Text>
                    </View>
                    <AiProgressBar progress={percent} />
                </View>
            ) : (
                <View className="overflow-hidden rounded-[16px] bg-surface-disc">
                    <AiDownloadStatusCard />
                </View>
            )}
            <FinanceChatUseAppleButton />
        </View>
    );
};
