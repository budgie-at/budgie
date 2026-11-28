import { Trans, useLingui } from '@lingui/react/macro';
import { router } from 'expo-router';
import { Text, View } from 'react-native';

import { MAX_FONT_SIZE_MULTIPLIER } from '../../../@generic/constant/max-font-size-multiplier.constant';
import { SettingsPillButton } from '../../../settings/components/settings-pill-button/settings-pill-button';
import { FinanceChatSelector } from '../../selector/finance-chat.selector';

export const FinanceChatModelErrorCard = () => {
    const { t } = useLingui();

    const handleChooseModel = () => {
        router.push('/finance-chat-model');
    };

    return (
        <View className="gap-y-[12px] px-5xl py-[12px]" testID={FinanceChatSelector.ModelErrorCard}>
            <Text className="text-primary text-[15px]" maxFontSizeMultiplier={MAX_FONT_SIZE_MULTIPLIER}>
                <Trans>The chat model couldn’t start. Close and reopen the app, or choose another model.</Trans>
            </Text>
            <SettingsPillButton label={t`Chat model`} variant="secondary" onPress={handleChooseModel} />
        </View>
    );
};
