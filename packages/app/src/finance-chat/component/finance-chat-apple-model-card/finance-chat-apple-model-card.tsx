import { FinanceChatModelEnum, logAndContinue } from '@budgie/contracts';
import { useAtomValue } from '@effect/atom-react/Hooks';
import { useLingui } from '@lingui/react/macro';

import { isDefined } from '@rnw-community/shared';

import { appRuntime } from '../../../@generic/runtime/app.runtime';
import { useSetting } from '../../../settings/hook/use-setting.hook';
import { updateSettingsMutation } from '../../../settings/mutation/update-settings.mutation';
import { financeChatAppleAvailabilityAtom } from '../../constant/finance-chat-apple-availability-atom.constant';
import { FINANCE_CHAT_MODEL_NAME, FINANCE_CHAT_UNAVAILABLE_REASON } from '../../constant/finance-chat-text.constant';
import { isFinanceChatModelUsable } from '../../utils/is-finance-chat-model-usable.util';
import { FinanceChatModelCardFrame } from '../finance-chat-model-card-frame/finance-chat-model-card-frame';
import { FinanceChatModelTradeOff } from '../finance-chat-model-trade-off/finance-chat-model-trade-off';

export const FinanceChatAppleModelCard = () => {
    const { t } = useLingui();
    const selectedModel = useSetting('financeChatModel');
    const availability = useAtomValue(financeChatAppleAvailabilityAtom);
    const isUsable = isFinanceChatModelUsable(FinanceChatModelEnum.APPLE_FOUNDATION, availability);
    const unavailableLabel = isDefined(availability.reason)
        ? t(FINANCE_CHAT_UNAVAILABLE_REASON[availability.reason])
        : t`Not available in your language`;
    const disabledReason = isUsable ? null : unavailableLabel;

    const handleSelect = () => {
        appRuntime.runFork(logAndContinue(updateSettingsMutation({ financeChatModel: FinanceChatModelEnum.APPLE_FOUNDATION })));
    };

    return (
        <FinanceChatModelCardFrame
            model={FinanceChatModelEnum.APPLE_FOUNDATION}
            title={t(FINANCE_CHAT_MODEL_NAME[FinanceChatModelEnum.APPLE_FOUNDATION])}
            isSelected={selectedModel === FinanceChatModelEnum.APPLE_FOUNDATION}
            isDisabled={!isUsable}
            disabledReason={disabledReason}
            onPress={handleSelect}
        >
            <FinanceChatModelTradeOff text={t`Fastest and the most fluent answers`} />
            <FinanceChatModelTradeOff text={t`No download, nothing extra to store`} />
            <FinanceChatModelTradeOff text={t`Needs a supported iPhone with Apple Intelligence on`} />
        </FinanceChatModelCardFrame>
    );
};
