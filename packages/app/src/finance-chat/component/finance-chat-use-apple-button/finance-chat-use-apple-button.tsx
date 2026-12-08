import { AiLanguageModelEnum, logAndContinue } from '@budgie/contracts';
import { useAtomValue } from '@effect/atom-react/Hooks';
import { useLingui } from '@lingui/react/macro';

import { appRuntime } from '../../../@generic/runtime/app.runtime';
import { appleIntelligenceAvailabilityAtom } from '../../../ai/constant/apple-intelligence-availability-atom.constant';
import { isAiLanguageModelUsable } from '../../../ai/utils/is-ai-language-model-usable.util';
import { SettingsPillButton } from '../../../settings/components/settings-pill-button/settings-pill-button';
import { updateSettingsMutation } from '../../../settings/mutation/update-settings.mutation';
import { FinanceChatSelector } from '../../selector/finance-chat.selector';

export const FinanceChatUseAppleButton = () => {
    const { t } = useLingui();
    const availability = useAtomValue(appleIntelligenceAvailabilityAtom);

    const handlePress = () => {
        appRuntime.runFork(logAndContinue(updateSettingsMutation({ aiLanguageModel: AiLanguageModelEnum.APPLE_FOUNDATION })));
    };

    if (!isAiLanguageModelUsable(AiLanguageModelEnum.APPLE_FOUNDATION, availability)) {
        return null;
    }

    return (
        <SettingsPillButton
            label={t`Switch to Apple Intelligence`}
            variant="secondary"
            size="sm"
            className="self-start"
            onPress={handlePress}
            testID={FinanceChatSelector.UseAppleButton}
        />
    );
};
