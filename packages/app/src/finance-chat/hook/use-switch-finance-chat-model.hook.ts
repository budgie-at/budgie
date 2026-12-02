import { AiLanguageModelEnum, logAndContinue } from '@budgie/contracts';
import { useAtomValue } from '@effect/atom-react/Hooks';

import { appRuntime } from '../../@generic/runtime/app.runtime';
import { chatModelSnapshotAtom } from '../../ai/constant/ai-snapshot-atoms.constant';
import { AiSubsystemStatusEnum } from '../../ai/enum/ai-subsystem-status.enum';
import { updateSettingsMutation } from '../../settings/mutation/update-settings.mutation';
import { financeChatAppleAvailabilityAtom } from '../constant/finance-chat-apple-availability-atom.constant';
import { isFinanceChatModelUsable } from '../utils/is-finance-chat-model-usable.util';
import { runFinanceChatConversation } from '../utils/run-finance-chat-conversation.util';

export const useSwitchFinanceChatModel = (): ((model: AiLanguageModelEnum) => void) => {
    const availability = useAtomValue(financeChatAppleAvailabilityAtom);
    const chatStatus = useAtomValue(chatModelSnapshotAtom, snapshot => snapshot.status);

    return model => {
        const isReady =
            model === AiLanguageModelEnum.APPLE_FOUNDATION
                ? isFinanceChatModelUsable(model, availability)
                : chatStatus === AiSubsystemStatusEnum.READY;

        if (isReady) {
            runFinanceChatConversation(service => service.switchModelAndRetry(model));

            return;
        }

        appRuntime.runFork(logAndContinue(updateSettingsMutation({ aiLanguageModel: model })));
    };
};
