import { UserIconNameEnum } from '@budgie/contracts';
import { useAtomValue } from '@effect/atom-react/Hooks';
import { useLingui } from '@lingui/react/macro';

import { GroupedListSection } from '../../../@generic/component/grouped-list-section/grouped-list-section';
import { useSetting } from '../../../settings/hook/use-setting.hook';
import { aiModelDownloadSummaryAtom } from '../../constant/ai-model-download-summary-atom.constant';
import { AiModelDownloadStatusEnum } from '../../enum/ai-model-download-status.enum';
import { AiEmbeddingStatusCard } from '../ai-embedding-status-card/ai-embedding-status-card';
import { AiFeatureToggle } from '../ai-feature-toggle/ai-feature-toggle';
import { AiModelRow } from '../ai-model-row/ai-model-row';
import { AiOnDeviceLinkCard } from '../ai-on-device-link-card/ai-on-device-link-card';
import { AiSystemStatusBanner } from '../ai-system-status-banner/ai-system-status-banner';
import { AiTranslationStatusCard } from '../ai-translation-status-card/ai-translation-status-card';

export const AiSettingsSection = () => {
    const { t } = useLingui();
    const isAiEnabled = useSetting('isAiEnabled');
    const isAiChatEnabled = useSetting('isAiChatEnabled');
    const isAiSuggestionsEnabled = useSetting('isAiSuggestionsEnabled');
    const isAiTranslationsEnabled = useSetting('isAiTranslationsEnabled');
    const isAiVoiceInputEnabled = useSetting('isAiVoiceInputEnabled');
    const isEverythingDownloaded = useAtomValue(aiModelDownloadSummaryAtom, summary => summary.status === AiModelDownloadStatusEnum.READY);
    const isLanguageModelInUse = isAiVoiceInputEnabled || isAiTranslationsEnabled || isAiChatEnabled;
    const featuresFooter = isEverythingDownloaded
        ? t`Everything runs privately on your phone.`
        : t`Everything runs privately on your phone. Budgie Lite and voice notes need a one-time download, best on Wi‑Fi.`;

    return (
        <>
            <GroupedListSection title={t`Features`} footer={featuresFooter}>
                <AiFeatureToggle
                    settingKey="isAiVoiceInputEnabled"
                    title={t`Voice notes`}
                    description={t`Speak an expense and Budgie fills in the transaction.`}
                    icon={UserIconNameEnum.Mic}
                />
                <AiFeatureToggle
                    settingKey="isAiSuggestionsEnabled"
                    title={t`Smart suggestions`}
                    description={t`Get category, tag, and note suggestions from your history.`}
                    icon={UserIconNameEnum.Sparkles}
                />
                <AiFeatureToggle
                    settingKey="isAiTranslationsEnabled"
                    title={t`Translate categories and tags`}
                    description={t`Generate English names and search keywords automatically.`}
                    icon={UserIconNameEnum.Languages}
                />
                <AiFeatureToggle
                    settingKey="isAiChatEnabled"
                    title={t`Ask Budgie`}
                    description={t`Chat about your spending, budgets, subscriptions and balances.`}
                    icon={UserIconNameEnum.MessageCircle}
                />
            </GroupedListSection>
            {isLanguageModelInUse ? (
                <GroupedListSection>
                    <AiModelRow />
                </GroupedListSection>
            ) : null}
            <GroupedListSection title={t`Status`}>
                <AiOnDeviceLinkCard />
                {isAiEnabled ? <AiSystemStatusBanner /> : null}
                {isAiTranslationsEnabled ? <AiTranslationStatusCard /> : null}
                {isAiSuggestionsEnabled ? <AiEmbeddingStatusCard /> : null}
            </GroupedListSection>
        </>
    );
};
