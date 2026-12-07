import { UserIconNameEnum } from '@budgie/contracts';
import { useAtomValue } from '@effect/atom-react/Hooks';
import { useLingui } from '@lingui/react/macro';
import { router } from 'expo-router';

import { isDefined } from '@rnw-community/shared';

import { GroupedListIcon } from '../../../@generic/component/grouped-list-icon/grouped-list-icon';
import { GroupedListRow } from '../../../@generic/component/grouped-list-row/grouped-list-row';
import { Icon } from '../../../@generic/component/icon/icon';
import { useSetting } from '../../../settings/hook/use-setting.hook';
import { AI_LANGUAGE_MODEL_NAME, AI_LANGUAGE_MODEL_UNAVAILABLE_REASON } from '../../constant/ai-language-model-text.constant';
import { appleIntelligenceAvailabilityAtom } from '../../constant/apple-intelligence-availability-atom.constant';
import { AiSelector } from '../../selector/ai.selector';
import { isAiLanguageModelUsable } from '../../utils/is-ai-language-model-usable.util';

export const AiModelRow = () => {
    const { t } = useLingui();
    const model = useSetting('aiLanguageModel');
    const availability = useAtomValue(appleIntelligenceAvailabilityAtom);

    const isUsable = isAiLanguageModelUsable(model, availability);
    const unavailableSubtitle = isDefined(availability.reason)
        ? t(AI_LANGUAGE_MODEL_UNAVAILABLE_REASON[availability.reason])
        : t`Doesn’t support the current language`;
    const subtitle = isUsable ? t(AI_LANGUAGE_MODEL_NAME[model]) : unavailableSubtitle;

    const handlePress = () => {
        router.push('/finance-chat-model');
    };

    return (
        <GroupedListRow
            title={t`AI model`}
            subtitle={subtitle}
            left={<GroupedListIcon icon={UserIconNameEnum.Sparkles} />}
            right={<Icon icon={UserIconNameEnum.ChevronRight} className="text-secondary-foreground" size={18} />}
            onPress={handlePress}
            testID={AiSelector.SettingsModelRow}
        />
    );
};
