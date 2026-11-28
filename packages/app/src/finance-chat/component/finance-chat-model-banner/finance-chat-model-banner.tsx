import { UserIconNameEnum, logAndContinue } from '@budgie/contracts';
import { useAtomValue } from '@effect/atom-react/Hooks';
import { Trans, useLingui } from '@lingui/react/macro';
import { router } from 'expo-router';
import { Text, View } from 'react-native';

import { HapticPressable } from '../../../@generic/component/haptic-pressable/haptic-pressable';
import { Icon } from '../../../@generic/component/icon/icon';
import { MAX_FONT_SIZE_MULTIPLIER } from '../../../@generic/constant/max-font-size-multiplier.constant';
import { appRuntime } from '../../../@generic/runtime/app.runtime';
import { useSetting } from '../../../settings/hook/use-setting.hook';
import { updateSettingsMutation } from '../../../settings/mutation/update-settings.mutation';
import { financeChatAppleAvailabilityAtom } from '../../constant/finance-chat-apple-availability-atom.constant';
import { FINANCE_CHAT_CHOICE_REASON } from '../../constant/finance-chat-text.constant';
import { FinanceChatSelector } from '../../selector/finance-chat.selector';
import { getFinanceChatChoiceReason } from '../../utils/get-finance-chat-choice-reason.util';

export const FinanceChatModelBanner = () => {
    const { t } = useLingui();
    const isDismissed = useSetting('isFinanceChatModelNoticeDismissed');
    const model = useSetting('financeChatModel');
    const availability = useAtomValue(financeChatAppleAvailabilityAtom);
    const reason = t(FINANCE_CHAT_CHOICE_REASON[getFinanceChatChoiceReason(model, availability)]);

    const handleDismiss = () => {
        appRuntime.runFork(logAndContinue(updateSettingsMutation({ isFinanceChatModelNoticeDismissed: true })));
    };

    const handleChange = () => {
        handleDismiss();
        router.push('/finance-chat-model');
    };

    if (isDismissed) {
        return null;
    }

    return (
        <View
            className="mx-5xl mb-[8px] flex-row items-center gap-x-[10px] rounded-[14px] bg-surface-disc px-[12px] py-[10px]"
            testID={FinanceChatSelector.ModelBanner}
        >
            <Text className="text-primary flex-1 text-[13px]" maxFontSizeMultiplier={MAX_FONT_SIZE_MULTIPLIER}>
                {reason}
            </Text>
            <HapticPressable
                accessibilityRole="button"
                accessibilityLabel={t`Change`}
                className="min-h-[32px] justify-center"
                onPress={handleChange}
                testID={FinanceChatSelector.ModelBannerChange}
            >
                <Text className="text-primary text-[13px] font-semibold" maxFontSizeMultiplier={MAX_FONT_SIZE_MULTIPLIER}>
                    <Trans>Change</Trans>
                </Text>
            </HapticPressable>
            <HapticPressable
                accessibilityRole="button"
                accessibilityLabel={t`Dismiss`}
                className="min-h-[32px] min-w-[32px] items-center justify-center"
                onPress={handleDismiss}
                testID={FinanceChatSelector.ModelBannerDismiss}
            >
                <Icon icon={UserIconNameEnum.X} className="text-secondary-foreground" size={16} />
            </HapticPressable>
        </View>
    );
};
