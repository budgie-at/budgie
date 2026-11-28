import { FinanceChatModelEnum, SettingsRepository } from '@budgie/contracts';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as SubscriptionRef from 'effect/SubscriptionRef';

import { Workload } from '../../@generic/service/workload.service';
import { AiSubsystemNameEnum } from '../../ai/enum/ai-subsystem-name.enum';
import { AiModelResidencyService } from '../../ai/service/ai-model-residency.service';

export class FinanceChatSessionService extends Context.Service<FinanceChatSessionService>()('@budgie/app/FinanceChatSessionService', {
    make: Effect.gen(function* () {
        const settingsRepository = yield* SettingsRepository;
        const residencyService = yield* AiModelResidencyService;
        const workload = yield* Workload;

        return {
            open: Effect.fn('FinanceChatSessionService.open')(function* () {
                const settings = yield* settingsRepository.getSettings();

                yield* Effect.acquireRelease(
                    SubscriptionRef.update(workload.foregroundCount, count => count + 1),
                    () => SubscriptionRef.update(workload.foregroundCount, count => count - 1)
                );

                if (settings.financeChatModel !== FinanceChatModelEnum.QWEN_1_7B) {
                    return true;
                }

                return yield* Effect.acquireRelease(residencyService.acquire(AiSubsystemNameEnum.CHAT), () =>
                    residencyService.release(AiSubsystemNameEnum.CHAT)
                );
            })
        };
    })
}) {
    static readonly layer = Layer.effect(FinanceChatSessionService, FinanceChatSessionService.make).pipe(
        Layer.provide([SettingsRepository.layer, AiModelResidencyService.layer, Workload.layer])
    );
}
