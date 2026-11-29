import { FinanceChatModelEnum, logAndContinue } from '@budgie/contracts';
import { useAtomValue } from '@effect/atom-react/Hooks';

import { appRuntime } from '../../../@generic/runtime/app.runtime';
import { chatModelSnapshotAtom } from '../../../ai/constant/ai-snapshot-atoms.constant';
import { AiSubsystemStatusEnum } from '../../../ai/enum/ai-subsystem-status.enum';
import { SettingsPillButton } from '../../../settings/components/settings-pill-button/settings-pill-button';
import { updateSettingsMutation } from '../../../settings/mutation/update-settings.mutation';
import { financeChatAppleAvailabilityAtom } from '../../constant/finance-chat-apple-availability-atom.constant';
import { isFinanceChatModelUsable } from '../../utils/is-finance-chat-model-usable.util';
import { runFinanceChatConversation } from '../../utils/run-finance-chat-conversation.util';

interface Props {
    readonly model: FinanceChatModelEnum;
    readonly label: string;
    readonly variant: 'cta' | 'secondary';
    readonly testID: string;
}

export const FinanceChatSwitchModelButton = ({ model, label, variant, testID }: Props) => {
    const availability = useAtomValue(financeChatAppleAvailabilityAtom);
    const { status: chatStatus } = useAtomValue(chatModelSnapshotAtom);
    const isUsable = isFinanceChatModelUsable(model, availability);
    const isReady = model === FinanceChatModelEnum.APPLE_FOUNDATION ? isUsable : chatStatus === AiSubsystemStatusEnum.READY;

    const handlePress = () => {
        if (isReady) {
            runFinanceChatConversation(service => service.switchModelAndRetry(model));

            return;
        }

        appRuntime.runFork(logAndContinue(updateSettingsMutation({ financeChatModel: model })));
    };

    if (!isUsable) {
        return null;
    }

    return <SettingsPillButton label={label} variant={variant} size="sm" onPress={handlePress} testID={testID} />;
};
