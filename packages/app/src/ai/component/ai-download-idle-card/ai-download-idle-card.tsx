import { AiLanguageModelEnum } from '@budgie/contracts';
import { useAtomValue } from '@effect/atom-react/Hooks';
import { Trans, useLingui } from '@lingui/react/macro';
import { Text, View } from 'react-native';

import { useFormatGigabytes } from '../../../@generic/hook/use-format-gigabytes.hook';
import { isAiEnabled } from '../../../@generic/utils/is-ai-enabled.util';
import { SettingsPillButton } from '../../../settings/components/settings-pill-button/settings-pill-button';
import { settingsAtom } from '../../../settings/constants/settings-atoms.constant';
import { AiDownloadSelector } from '../../ai-download.selector';
import { AiModelDownloadStatusEnum } from '../../enum/ai-model-download-status.enum';
import { useAiDownloadPreflight } from '../../hook/use-ai-download-preflight.hook';
import { useAiModelDownloadActions } from '../../hook/use-ai-model-download-actions.hook';
import { AiDownloadCardFrame } from '../ai-download-card-frame/ai-download-card-frame';
import { AiDownloadPreflightNote } from '../ai-download-preflight-note/ai-download-preflight-note';

export const AiDownloadIdleCard = () => {
    const { t } = useLingui();
    const formatGigabytes = useFormatGigabytes();
    const preflight = useAiDownloadPreflight();
    const actions = useAiModelDownloadActions();
    const isAskBudgieOnLite = useAtomValue(
        settingsAtom,
        settings => settings.isAiChatEnabled && settings.aiLanguageModel === AiLanguageModelEnum.QWEN_1_7B
    );

    const remaining = formatGigabytes(preflight.remainingBytes);
    const total = formatGigabytes(preflight.totalBytes);
    const downloadHint = preflight.hasEnoughSpace ? void 0 : t`Not enough free space for the download.`;

    if (preflight.status === AiModelDownloadStatusEnum.NOT_STARTED) {
        return (
            <AiDownloadCardFrame
                status={preflight.status}
                testID={AiDownloadSelector.StatusCard}
                subtitle={t`${remaining} GB one-time download`}
            >
                <View className="gap-y-sm">
                    <AiDownloadPreflightNote preflight={preflight} />
                </View>

                <SettingsPillButton
                    testID={AiDownloadSelector.DownloadButton}
                    variant="secondary"
                    label={t`Download ${remaining} GB`}
                    onPress={actions.resume}
                    isDisabled={!preflight.hasEnoughSpace}
                    accessibilityHint={downloadHint}
                />
            </AiDownloadCardFrame>
        );
    }

    const isReady = preflight.status === AiModelDownloadStatusEnum.READY;
    const readyDescription = isAskBudgieOnLite
        ? t`Categories, tags, voice notes and Ask Budgie are handled on this phone.`
        : t`Categories, tags and voice notes are handled on this phone.`;
    const description = isReady ? readyDescription : t`Turn on on-device AI to download the models.`;
    const subtitle = isAiEnabled() ? description : t`Not available in this version`;

    return (
        <AiDownloadCardFrame status={preflight.status} testID={AiDownloadSelector.StatusCard} subtitle={subtitle}>
            {isReady ? (
                <Text className="text-[17px] text-primary">
                    <Trans>{total} GB on this phone</Trans>
                </Text>
            ) : null}
        </AiDownloadCardFrame>
    );
};
