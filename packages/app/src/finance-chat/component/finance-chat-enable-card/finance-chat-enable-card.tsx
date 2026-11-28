import { logAndContinue } from '@budgie/contracts';
import { Trans, useLingui } from '@lingui/react/macro';
import { Text, View } from 'react-native';

import { MAX_FONT_SIZE_MULTIPLIER } from '../../../@generic/constant/max-font-size-multiplier.constant';
import { appRuntime } from '../../../@generic/runtime/app.runtime';
import { toastOnFailure } from '../../../@generic/utils/toast-on-failure.util';
import { SettingsPillButton } from '../../../settings/components/settings-pill-button/settings-pill-button';
import { updateAiFeatureMutation } from '../../../settings/mutation/update-settings.mutation';
import { FinanceChatSelector } from '../../selector/finance-chat.selector';

export const FinanceChatEnableCard = () => {
    const { t } = useLingui();

    const handleEnable = () => {
        appRuntime.runFork(
            logAndContinue(updateAiFeatureMutation('isAiChatEnabled', true).pipe(toastOnFailure(t`Could not update AI feature`)))
        );
    };

    return (
        <View className="gap-y-[12px] px-5xl py-[12px]" testID={FinanceChatSelector.EnableCard}>
            <Text className="text-primary text-[15px]" maxFontSizeMultiplier={MAX_FONT_SIZE_MULTIPLIER}>
                <Trans>Turn on Ask Budgie to chat about your spending, budgets and balances. It runs privately on your phone.</Trans>
            </Text>
            <SettingsPillButton label={t`Turn on`} variant="cta" onPress={handleEnable} testID={FinanceChatSelector.EnableButton} />
        </View>
    );
};
