import { FinanceChatModelEnum, logAndContinue } from '@budgie/contracts';
import { useAtomValue } from '@effect/atom-react/Hooks';
import { useLingui } from '@lingui/react/macro';

import { appRuntime } from '../../../@generic/runtime/app.runtime';
import { SettingsPillButton } from '../../../settings/components/settings-pill-button/settings-pill-button';
import { updateSettingsMutation } from '../../../settings/mutation/update-settings.mutation';
import { financeChatAppleAvailabilityAtom } from '../../constant/finance-chat-apple-availability-atom.constant';
import { FinanceChatSelector } from '../../selector/finance-chat.selector';
import { isFinanceChatModelUsable } from '../../utils/is-finance-chat-model-usable.util';

export const FinanceChatUseAppleButton = () => {
    const { t } = useLingui();
    const availability = useAtomValue(financeChatAppleAvailabilityAtom);

    const handlePress = () => {
        appRuntime.runFork(logAndContinue(updateSettingsMutation({ financeChatModel: FinanceChatModelEnum.APPLE_FOUNDATION })));
    };

    if (!isFinanceChatModelUsable(FinanceChatModelEnum.APPLE_FOUNDATION, availability)) {
        return null;
    }

    return (
        <SettingsPillButton
            label={t`Switch to Apple Intelligence`}
            variant="secondary"
            size="sm"
            onPress={handlePress}
            testID={FinanceChatSelector.UseAppleButton}
        />
    );
};
