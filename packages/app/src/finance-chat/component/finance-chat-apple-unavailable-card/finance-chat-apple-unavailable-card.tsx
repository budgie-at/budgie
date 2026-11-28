import { useAtomValue } from '@effect/atom-react/Hooks';
import { Trans, useLingui } from '@lingui/react/macro';
import { router } from 'expo-router';
import { Text, View } from 'react-native';

import { isDefined } from '@rnw-community/shared';

import { MAX_FONT_SIZE_MULTIPLIER } from '../../../@generic/constant/max-font-size-multiplier.constant';
import { SettingsPillButton } from '../../../settings/components/settings-pill-button/settings-pill-button';
import { financeChatAppleAvailabilityAtom } from '../../constant/finance-chat-apple-availability-atom.constant';
import { FINANCE_CHAT_UNAVAILABLE_REASON } from '../../constant/finance-chat-text.constant';
import { FinanceChatSelector } from '../../selector/finance-chat.selector';

export const FinanceChatAppleUnavailableCard = () => {
    const { t } = useLingui();
    const { reason } = useAtomValue(financeChatAppleAvailabilityAtom);
    const reasonLabel = isDefined(reason) ? t(FINANCE_CHAT_UNAVAILABLE_REASON[reason]) : null;

    const handleChooseModel = () => {
        router.push('/finance-chat-model');
    };

    return (
        <View className="gap-y-[12px] px-5xl py-[12px]" testID={FinanceChatSelector.AppleUnavailableCard}>
            <Text className="text-primary text-[15px]" maxFontSizeMultiplier={MAX_FONT_SIZE_MULTIPLIER}>
                <Trans>Apple Intelligence isn’t available right now. Choose Budgie Lite to keep chatting.</Trans>
            </Text>
            {isDefined(reasonLabel) ? (
                <Text className="text-secondary-foreground text-[13px]" maxFontSizeMultiplier={MAX_FONT_SIZE_MULTIPLIER}>
                    {reasonLabel}
                </Text>
            ) : null}
            <SettingsPillButton label={t`Chat model`} variant="secondary" onPress={handleChooseModel} />
        </View>
    );
};
