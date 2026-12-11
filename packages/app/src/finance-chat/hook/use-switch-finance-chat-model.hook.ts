import { AiLanguageModelEnum, SettingsRepository, logAndContinue } from '@budgie/contracts';
import { useAtomValue } from '@effect/atom-react/Hooks';
import * as Duration from 'effect/Duration';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';
import * as Schedule from 'effect/Schedule';

import { appAtomRegistry } from '../../@generic/constant/app-atom-registry.constant';
import { appRuntime } from '../../@generic/runtime/app.runtime';
import { chatModelSnapshotAtom } from '../../ai/constant/ai-snapshot-atoms.constant';
import { appleIntelligenceAvailabilityAtom } from '../../ai/constant/apple-intelligence-availability-atom.constant';
import { AiSubsystemStatusEnum } from '../../ai/enum/ai-subsystem-status.enum';
import { updateSettingsMutation } from '../../settings/mutation/update-settings.mutation';
import { isFinanceChatModelUsable } from '../utils/is-finance-chat-model-usable.util';
import { runFinanceChatConversation } from '../utils/run-finance-chat-conversation.util';
import { withFinanceChatConversationService } from '../utils/with-finance-chat-conversation-service.util';

const isChatModelReady = Effect.sync(() => appAtomRegistry.get(chatModelSnapshotAtom).status === AiSubsystemStatusEnum.READY);

const waitForChatModel = Effect.repeat(isChatModelReady, {
    schedule: Schedule.spaced(Duration.millis(500)),
    until: isReady => isReady
}).pipe(Effect.timeoutOption(Duration.minutes(2)));

export const useSwitchFinanceChatModel = (): ((model: AiLanguageModelEnum) => void) => {
    const availability = useAtomValue(appleIntelligenceAvailabilityAtom);

    return model => {
        if (model === AiLanguageModelEnum.APPLE_FOUNDATION && !isFinanceChatModelUsable(model, availability)) {
            appRuntime.runFork(logAndContinue(updateSettingsMutation({ aiLanguageModel: model })));

            return;
        }

        if (model === AiLanguageModelEnum.APPLE_FOUNDATION) {
            runFinanceChatConversation(service => service.switchModelAndRetry(model));

            return;
        }

        appRuntime.runFork(
            logAndContinue(
                Effect.gen(function* () {
                    yield* updateSettingsMutation({ aiLanguageModel: model });

                    const readiness = yield* waitForChatModel;
                    const settings = yield* Effect.flatMap(SettingsRepository, settingsRepository => settingsRepository.getSettings());

                    if (Option.isSome(readiness) && settings.aiLanguageModel === model) {
                        yield* withFinanceChatConversationService(service => service.retry());
                    }
                })
            )
        );
    };
};
