import { logAndContinue } from '@budgie/contracts';
import * as Effect from 'effect/Effect';

import type { SyncApplyResultInterface } from '../../apply/interface/sync-apply-result.interface';
import type { SyncAutomationService } from '../../automation/service/sync-automation.service';
import type { CloudSyncSessionState } from '../service/cloud-sync-session-state.service';

export const automateSyncApplyResult = (
    state: Pick<CloudSyncSessionState['Service'], 'trackOwnerTransferRetries'>,
    automationService: SyncAutomationService['Service'],
    result: SyncApplyResultInterface
) =>
    logAndContinue(
        Effect.gen(function* () {
            yield* state.trackOwnerTransferRetries(result.ownerTransferRetries);
            for (const rejection of result.rejected) {
                yield* Effect.logError(rejection);
            }
            yield* automationService.afterApply(result);
        })
    );
