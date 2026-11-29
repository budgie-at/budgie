import { FinanceChatModelEnum } from '@budgie/contracts';
import { useAtomValue } from '@effect/atom-react/Hooks';
import { useLingui } from '@lingui/react/macro';
import { Text, View } from 'react-native';

import { MAX_FONT_SIZE_MULTIPLIER } from '../../../@generic/constant/max-font-size-multiplier.constant';
import { useSetting } from '../../../settings/hook/use-setting.hook';
import { financeChatAppleAvailabilityAtom } from '../../constant/finance-chat-apple-availability-atom.constant';
import { FINANCE_CHAT_MODEL_NAME } from '../../constant/finance-chat-text.constant';
import { FinanceChatSelector } from '../../selector/finance-chat.selector';
import { isFinanceChatModelUsable } from '../../utils/is-finance-chat-model-usable.util';
import { FinanceChatSwitchModelButton } from '../finance-chat-switch-model-button/finance-chat-switch-model-button';

export const FinanceChatModelErrorCard = () => {
    const { t } = useLingui();
    const model = useSetting('financeChatModel');
    const otherModel =
        model === FinanceChatModelEnum.APPLE_FOUNDATION ? FinanceChatModelEnum.QWEN_1_7B : FinanceChatModelEnum.APPLE_FOUNDATION;
    const otherModelName = t(FINANCE_CHAT_MODEL_NAME[otherModel]);
    const availability = useAtomValue(financeChatAppleAvailabilityAtom);
    const message = isFinanceChatModelUsable(otherModel, availability)
        ? t`The chat model couldn’t start. Close and reopen the app, or switch models.`
        : t`The chat model couldn’t start. Close and reopen the app.`;

    return (
        <View className="items-start gap-y-[12px] px-5xl py-[12px]" testID={FinanceChatSelector.ModelErrorCard}>
            <Text className="text-primary text-[15px]" maxFontSizeMultiplier={MAX_FONT_SIZE_MULTIPLIER}>
                {message}
            </Text>
            <FinanceChatSwitchModelButton
                model={otherModel}
                label={t`Switch to ${otherModelName}`}
                variant="secondary"
                testID={FinanceChatSelector.SwitchModelButton}
            />
        </View>
    );
};
