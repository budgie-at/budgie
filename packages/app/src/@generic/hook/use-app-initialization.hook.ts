import { BudgetPeriodCloseService } from '@budgie/budget';
import { CloudSyncService } from '@budgie/cloud-sync';
import { SyncIdentityRepository, logAndContinue } from '@budgie/contracts';
import { YieldTagRepairService } from '@budgie/sync';
import { i18n } from '@lingui/core';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';
import * as Fiber from 'effect/Fiber';
import * as Option from 'effect/Option';
import * as SplashScreen from 'expo-splash-screen';
import { useEffect } from 'react';

import { emptyFn, isDefined } from '@rnw-community/shared';

import { AuthService } from '../../auth/service/auth.service';
import { BROKERAGE_FUNDING_TITLE } from '../../brokerage/constant/brokerage-funding-title.constant';
import { BrokerageService } from '../../brokerage/service/brokerage.service';
import { CloudBackupTriggerService } from '../../cloud-backup/service/cloud-backup-trigger.service';
import { InzhurPendingTopUpService } from '../../inzhur/service/inzhur-pending-top-up.service';
import { HistoricalMarketDataDrainerService } from '../../market-data/service/historical-market-data-drainer.service';
import { OnboardingService } from '../../onboarding/service/onboarding.service';
import { SiriCatalogService } from '../../siri/service/siri-catalog.service';
import { AppDataSyncService } from '../../sync/service/app-data-sync.service';
import { BackgroundSyncSessionService } from '../../sync/service/background-sync-session.service';
import { WidgetSnapshotService } from '../../widget/service/widget-snapshot.service';
import { appAtomRegistry } from '../constant/app-atom-registry.constant';
import { splashScreenHiddenAtom } from '../constant/splash-screen-hidden-atom.constant';
import { appRuntime, bootLoggerLayer } from '../runtime/app.runtime';
import { BackgroundTaskCoordinatorService } from '../service/background-task-coordinator.service';
import { Workload } from '../service/workload.service';
import { createLazyServiceLoader } from '../utils/create-lazy-service-loader.util';
import { waitForIdle } from '../utils/wait-for-idle.util';

const withInzhurStatementReminderService = createLazyServiceLoader(
    () => import('../../inzhur/service/inzhur-statement-reminder.service'),
    ({ InzhurStatementReminderService }) => ({ service: InzhurStatementReminderService, layer: InzhurStatementReminderService.layer })
);
const withCategoryIconBackfillService = createLazyServiceLoader(
    () => import('../../category/service/category-icon-backfill.service'),
    ({ CategoryIconBackfillService }) => ({ service: CategoryIconBackfillService, layer: CategoryIconBackfillService.layer })
);
const withDatabaseMaintenanceService = createLazyServiceLoader(
    () => import('../drizzle/service/database-maintenance.service'),
    ({ DatabaseMaintenanceService }) => ({ service: DatabaseMaintenanceService, layer: DatabaseMaintenanceService.layer })
);
const withDatabaseKeyDerivationService = createLazyServiceLoader(
    () => import('../drizzle/service/database-key-derivation.service'),
    ({ DatabaseKeyDerivationService }) => ({ service: DatabaseKeyDerivationService, layer: DatabaseKeyDerivationService.layer })
);
const withEnableBankingTitleRepairService = createLazyServiceLoader(
    () => import('@budgie/sync'),
    ({ EnableBankingTitleRepairService }) => ({
        service: EnableBankingTitleRepairService,
        layer: EnableBankingTitleRepairService.layer
    })
);

const KEY_DERIVATION_DELAY_MS = 5_000;
const ICON_BACKFILL_DELAY_MS = 10_000;
const MAINTENANCE_DELAY_MS = 15_000;
const STARTUP_SERVICE_DELAY_MS = 1_000;

const waitForNextFrame: Effect.Effect<void> = Effect.suspend(() =>
    isDefined(globalThis.requestAnimationFrame)
        ? Effect.callback(resume => {
              const frameHandle = globalThis.requestAnimationFrame(() => {
                  resume(Effect.void);
              });

              return Effect.sync(() => {
                  globalThis.cancelAnimationFrame(frameHandle);
              });
          })
        : Effect.yieldNow
);

const registerBackgroundTasks = Effect.gen(function* () {
    const authService = yield* AuthService;
    const backgroundTaskCoordinatorService = yield* BackgroundTaskCoordinatorService;
    const inzhurPendingTopUpService = yield* InzhurPendingTopUpService;

    yield* Effect.forEach(
        [
            authService.ensurePinBackgroundAccessibility(),
            backgroundTaskCoordinatorService.register(),
            withInzhurStatementReminderService(service => service.start),
            inzhurPendingTopUpService.start
        ],
        logAndContinue,
        { concurrency: 'unbounded', discard: true }
    );
});

const startCloudServices = Effect.gen(function* () {
    const cloudBackupTriggerService = yield* Effect.serviceOption(CloudBackupTriggerService);

    if (Option.isSome(cloudBackupTriggerService)) {
        yield* logAndContinue(cloudBackupTriggerService.value.start());
    }

    yield* logAndContinue((yield* Workload).run((yield* SyncIdentityRepository).backfill()));

    const cloudSyncService = yield* Effect.serviceOption(CloudSyncService);

    if (Option.isSome(cloudSyncService)) {
        yield* logAndContinue(cloudSyncService.value.start());
    }
});

const scheduleDeferredStartupTasks = Effect.gen(function* () {
    const workload = yield* Workload;

    yield* workload.schedule(
        'database-key-derivation',
        Effect.andThen(
            Effect.sleep(KEY_DERIVATION_DELAY_MS),
            withDatabaseKeyDerivationService(service => service.derive())
        ).pipe(logAndContinue),
        { replace: true }
    );
    yield* workload.schedule(
        'category-icon-backfill',
        Effect.andThen(
            Effect.sleep(ICON_BACKFILL_DELAY_MS),
            workload.run(withCategoryIconBackfillService(service => service.applyConfidentIcons()))
        ).pipe(logAndContinue),
        { replace: true }
    );
    yield* workload.schedule(
        'database-maintenance-compact',
        Effect.sleep(MAINTENANCE_DELAY_MS).pipe(
            Effect.andThen(withDatabaseMaintenanceService(service => service.packSyncRecords()).pipe(Effect.catch(Effect.logError))),
            Effect.andThen(workload.awaitBackgroundAllowed),
            Effect.andThen(workload.run(withDatabaseMaintenanceService(service => service.compact()))),
            logAndContinue
        ),
        { replace: true }
    );
});

const initializeAppServices = Effect.gen(function* () {
    const workload = yield* Workload;
    const appDataSyncService = yield* AppDataSyncService;
    const onboardingService = yield* OnboardingService;

    yield* Effect.forkDetach(appDataSyncService.drainWalletCapturesOnInvocation);
    yield* registerBackgroundTasks;
    yield* Effect.flatMap(WidgetSnapshotService, service => service.start());
    yield* Effect.flatMap(SiriCatalogService, service => service.start());
    yield* Effect.flatMap(BackgroundSyncSessionService, service => service.start());
    yield* startCloudServices;

    yield* logAndContinue(workload.run(withEnableBankingTitleRepairService(service => service.runOnce()))).pipe(
        Effect.andThen(logAndContinue(workload.run(appDataSyncService.sync())))
    );
    yield* logAndContinue(
        Effect.flatMap(BudgetPeriodCloseService, service =>
            Effect.flatMap(DateTime.nowAsDate, now => workload.run(service.closeDuePeriods(now)))
        )
    );
    yield* logAndContinue(onboardingService.initializeLocale());
    yield* Effect.all(
        [
            logAndContinue(Effect.flatMap(HistoricalMarketDataDrainerService, service => service.enqueueActiveAccounts())),
            logAndContinue(Effect.flatMap(YieldTagRepairService, service => workload.run(service.runOnce()))),
            logAndContinue(
                Effect.flatMap(BrokerageService, service => workload.run(service.reconcileFunding(i18n._(BROKERAGE_FUNDING_TITLE))))
            )
        ],
        { concurrency: 'unbounded', discard: true }
    );
    yield* scheduleDeferredStartupTasks;
});

const scheduleAppServicesInitialization = Effect.sleep(STARTUP_SERVICE_DELAY_MS).pipe(
    Effect.andThen(waitForIdle),
    Effect.andThen(initializeAppServices.pipe(logAndContinue, Effect.forkDetach))
);

const hideSplashScreen = Effect.andThen(waitForNextFrame, waitForNextFrame).pipe(
    Effect.andThen(
        Effect.promise(() => SplashScreen.hideAsync()).pipe(
            Effect.ensuring(
                Effect.sync(() => {
                    appAtomRegistry.set(splashScreenHiddenAtom, true);
                    performance.mark('budgie:splash-hidden');
                })
            )
        )
    )
);

export const useAppInitialization = (success: boolean) => {
    useEffect(() => {
        if (!success) {
            return emptyFn;
        }

        let runtimeFiber: Fiber.Fiber<void> | null = null;
        const splashFiber = logAndContinue(hideSplashScreen).pipe(
            Effect.andThen(
                Effect.sync(() => {
                    runtimeFiber = appRuntime.runFork(
                        Effect.sync(() => performance.mark('budgie:runtime-ready')).pipe(
                            Effect.andThen(scheduleAppServicesInitialization),
                            Effect.asVoid
                        )
                    );
                })
            ),
            Effect.provide(bootLoggerLayer),
            Effect.runFork
        );

        return () => {
            splashFiber.interruptUnsafe();
            runtimeFiber?.interruptUnsafe();
        };
    }, [success]);
};
