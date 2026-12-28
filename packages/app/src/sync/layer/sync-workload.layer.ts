import { RecurringRefreshService } from '@budgie/recurring';
import { SyncWorkload, TransferConsolidationDrainerService } from '@budgie/sync';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { Workload } from '../../@generic/service/workload.service';
import { RecurringRefreshModeEnum } from '../../recurring/enum/recurring-refresh-mode.enum';
import { RecurringReminderService } from '../../recurring/service/recurring-reminder.service';
import { scheduleRecurringRefresh } from '../../recurring/utils/schedule-recurring-refresh.util';
import { RuleApplicationDrainerService } from '../../rule/service/rule-application-drainer.service';

export const syncWorkloadLayer = Layer.effect(
    SyncWorkload,
    Effect.gen(function* () {
        const workload = yield* Workload;
        const recurringRefreshService = yield* RecurringRefreshService;
        const recurringReminderService = yield* RecurringReminderService;
        const ruleApplicationDrainerService = yield* RuleApplicationDrainerService;
        const transferConsolidationDrainerService = yield* TransferConsolidationDrainerService;

        return SyncWorkload.of({
            run: workload.run,
            runUser: workload.runUser,
            runScheduled: workload.runScheduled,
            schedule: workload.scheduleBackground,
            hasQueuedWork: workload.hasQueuedWork,
            hasQueuedUserWork: workload.hasQueuedUserWork,
            awaitQueuedUserWork: workload.awaitQueuedUserWork,
            enqueueRecentMatch: scheduleRecurringRefresh(RecurringRefreshModeEnum.RECENT).pipe(
                Effect.provideService(Workload, workload),
                Effect.provideService(RecurringRefreshService, recurringRefreshService),
                Effect.provideService(RecurringReminderService, recurringReminderService)
            ),
            enqueueRuleApplication: ruleApplicationDrainerService.enqueueTransactions,
            enqueueTransferConsolidation: transferConsolidationDrainerService.enqueue
        });
    })
).pipe(Layer.provide([Workload.layer, RuleApplicationDrainerService.layer, RecurringRefreshService.layer, RecurringReminderService.layer]));
