import { Db, RecurringMatchSourceEnum, SettingsRepository } from '@budgie/contracts';
import { RecurringRefreshService, RecurringRepository } from '@budgie/recurring';
import { SyncWorkload, TransferConsolidationDrainerService } from '@budgie/sync';
import { getUnixTime } from 'date-fns/getUnixTime';
import { subDays } from 'date-fns/subDays';
import * as Cause from 'effect/Cause';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { isDefined } from '@rnw-community/shared';

import { Workload } from '../../@generic/service/workload.service';
import { RecurringReminderService } from '../../recurring/service/recurring-reminder.service';
import { RuleApplicationDrainerService } from '../../rule/service/rule-application-drainer.service';

export const syncWorkloadLayer = Layer.effect(
    SyncWorkload,
    Effect.gen(function* () {
        const workload = yield* Workload;
        const recurringRepository = yield* RecurringRepository;
        const settingsRepository = yield* SettingsRepository;
        const recurringReminderService = yield* RecurringReminderService;
        const ruleApplicationDrainerService = yield* RuleApplicationDrainerService;
        const transferConsolidationDrainerService = yield* TransferConsolidationDrainerService;

        const provisionalLinks = new WeakMap<object, ReadonlySet<number>>();
        const matchPendingPayments = Effect.fnUntraced(function* (pending: boolean, latestImport?: number) {
            const now = yield* DateTime.nowAsDate;
            if (pending && isDefined(latestImport) && latestImport < getUnixTime(subDays(now, 60))) {
                return;
            }
            const database = (yield* Db).$primary;
            const previous = provisionalLinks.get(database);
            if (!pending && !isDefined(previous)) {
                return;
            }

            const inserted = new Set<number>();
            const repository = pending
                ? RecurringRepository.of({
                      ...recurringRepository,
                      updateSeries: recurringRepository.findSeriesById,
                      upsertAutoLinks: inputs =>
                          Effect.gen(function* () {
                              const links = yield* recurringRepository.upsertAutoLinks(inputs);
                              for (const link of links) {
                                  inserted.add(link.id);
                              }

                              return [...links];
                          })
                  })
                : recurringRepository;
            const matcher = yield* RecurringRefreshService.make.pipe(
                Effect.provideService(RecurringRepository, repository),
                Effect.provideService(SettingsRepository, settingsRepository)
            );
            const reconcile = Effect.gen(function* () {
                if (isDefined(previous)) {
                    const links = yield* recurringRepository.findLinks;
                    const automatic = links.filter(
                        link => previous.has(link.id) && link.matchedBy === RecurringMatchSourceEnum.AUTO && !link.isExcluded
                    );
                    yield* recurringRepository.setLinksDeletedAt(
                        automatic.map(link => link.id),
                        now
                    );
                }
                yield* matcher.matchRecent(now);
            });
            yield* Effect.uninterruptibleMask(restore =>
                Effect.gen(function* () {
                    yield* Db.transaction(restore(reconcile));
                    if (inserted.size > 0) {
                        provisionalLinks.set(database, inserted);
                    } else {
                        provisionalLinks.delete(database);
                    }
                })
            );

            if (pending && isDefined(latestImport)) {
                yield* workload.schedule('sync:pending-reminders', recurringReminderService.reschedule(now), { replace: true });
            }
        });

        return SyncWorkload.of({
            run: workload.run,
            runUser: workload.runUser,
            runScheduled: workload.runScheduled,
            schedule: workload.scheduleBackground,
            hasQueuedWork: workload.hasQueuedWork,
            hasQueuedUserWork: workload.hasQueuedUserWork,
            awaitQueuedUserWork: workload.awaitQueuedUserWork,
            matchPendingPayments: (pending, latestImport) =>
                matchPendingPayments(pending, latestImport).pipe(
                    Effect.catchCause(cause => (Cause.hasInterrupts(cause) ? Effect.interrupt : Effect.logError(cause)))
                ),
            enqueueRuleApplication: ruleApplicationDrainerService.enqueueTransactions,
            enqueueTransferConsolidation: transferConsolidationDrainerService.enqueue
        });
    })
).pipe(
    Layer.provide([
        Workload.layer,
        RuleApplicationDrainerService.layer,
        SettingsRepository.layer,
        RecurringRepository.layer,
        RecurringReminderService.layer
    ])
);
