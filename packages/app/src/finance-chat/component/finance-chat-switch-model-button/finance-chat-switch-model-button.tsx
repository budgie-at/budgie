import { AiLanguageModelEnum } from '@budgie/contracts';
import { useAtomValue } from '@effect/atom-react/Hooks';

import { appleIntelligenceAvailabilityAtom } from '../../../ai/constant/apple-intelligence-availability-atom.constant';
import { isAiLanguageModelUsable } from '../../../ai/utils/is-ai-language-model-usable.util';
import { SettingsPillButton } from '../../../settings/components/settings-pill-button/settings-pill-button';
import { useSwitchFinanceChatModel } from '../../hook/use-switch-finance-chat-model.hook';

interface Props {
    readonly model: AiLanguageModelEnum;
    readonly label: string;
    readonly testID: string;
}

export const FinanceChatSwitchModelButton = ({ model, label, testID }: Props) => {
    const availability = useAtomValue(appleIntelligenceAvailabilityAtom);
    const switchModel = useSwitchFinanceChatModel();

    const handlePress = () => {
        switchModel(model);
    };

    if (!isAiLanguageModelUsable(model, availability)) {
        return null;
    }

    return <SettingsPillButton label={label} variant="secondary" size="sm" onPress={handlePress} testID={testID} />;
};
