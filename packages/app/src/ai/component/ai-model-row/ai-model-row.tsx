import { UserIconNameEnum } from '@budgie/contracts';
import { useAtomValue } from '@effect/atom-react/Hooks';
import { useLingui } from '@lingui/react/macro';
import { router } from 'expo-router';

import { isDefined } from '@rnw-community/shared';

import { GroupedListIcon } from '../../../@generic/component/grouped-list-icon/grouped-list-icon';
import { GroupedListRow } from '../../../@generic/component/grouped-list-row/grouped-list-row';
import { useSetting } from '../../../settings/hook/use-setting.hook';
import {
    AI_LANGUAGE_MODEL_LANGUAGE_UNSUPPORTED_REASON,
    AI_LANGUAGE_MODEL_NAME,
    AI_LANGUAGE_MODEL_UNAVAILABLE_REASON
} from '../../constant/ai-language-model-text.constant';
import { appleIntelligenceAvailabilityAtom } from '../../constant/apple-intelligence-availability-atom.constant';
import { AiSelector } from '../../selector/ai.selector';
import { isAiLanguageModelUsable } from '../../utils/is-ai-language-model-usable.util';
import { isAppleIntelligenceOffered } from '../../utils/is-apple-intelligence-offered.util';

export const AiModelRow = () => {
    const { t } = useLingui();
    const model = useSetting('aiLanguageModel');
    const availability = useAtomValue(appleIntelligenceAvailabilityAtom);

    const isUsable = isAiLanguageModelUsable(model, availability);
    const unavailableSubtitle = isDefined(availability.reason)
        ? t(AI_LANGUAGE_MODEL_UNAVAILABLE_REASON[availability.reason])
        : t(AI_LANGUAGE_MODEL_LANGUAGE_UNSUPPORTED_REASON);
    const modelName = t(AI_LANGUAGE_MODEL_NAME[model]);
    const subtitle = isUsable ? modelName : [modelName, unavailableSubtitle].join(' · ');
    const isSwitchable = isAppleIntelligenceOffered(availability) || !isUsable;

    const handlePress = () => {
        router.push('/finance-chat-model');
    };

    return (
        <GroupedListRow
            title={t`AI model`}
            subtitle={subtitle}
            left={<GroupedListIcon icon={UserIconNameEnum.Cpu} />}
            {...(isSwitchable && { onPress: handlePress })}
            testID={AiSelector.SettingsModelRow}
        />
    );
};
