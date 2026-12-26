import { vi } from 'bun:test';

import { DatabaseChangeService } from '@app/@generic/drizzle/service/database-change.service';
import { appServicesLayer, appServicesWithoutDrainerLayer } from '@app/@generic/runtime/app-services.layer';
import { DatabaseExportService } from '@app/export/service/database-export.service';
import { financeChatLayer } from '@app/finance-chat/layer/finance-chat.layer';
import { FinanceChatSessionService } from '@app/finance-chat/service/finance-chat-session.service';
import { BalanceQueryService } from '@app/finance-query/service/balance-query.service';
import { BudgetStatusQueryService } from '@app/finance-query/service/budget-status-query.service';
import { RecurringQueryService } from '@app/finance-query/service/recurring-query.service';
import { SpendingQueryService } from '@app/finance-query/service/spending-query.service';
import { DatabaseImportService } from '@app/import/service/database-import.service';
import { InzhurStatementReminderService } from '@app/inzhur/service/inzhur-statement-reminder.service';
import { makeTestDatabase, makeTestPlatformLayer } from '@budgie-at/test-kit';
import { Db } from '@budgie/contracts';
import { ExporterService, ImporterService } from '@budgie/import-export';
import {
    AccountReissueMergeService,
    BinanceRateLimitMs,
    ErsteSyncService,
    FileImportAccountService,
    InzhurGainService,
    InzhurOperationsImportService,
    InzhurSetupService,
    MONOBANK_RATE_LIMIT_MS,
    MonobankRetryBaseDelayMs,
    OwnTransferRepairService,
    PrivatbankCategoryMatcherService,
    PrivatbankSyncService,
    ResyncService,
    SyncBalanceReconciliationService,
    SyncOperationMetadataService,
    SyncProviderRegistryService,
    SyncRepairService,
    UnpairedOwnCardTransferRepairService,
    WiseStatementImportService
} from '@budgie/sync';
import * as Clock from 'effect/Clock';
import * as Duration from 'effect/Duration';
import * as Effect from 'effect/Effect';
import * as FetchHttpClient from 'effect/http/FetchHttpClient';
import * as Layer from 'effect/Layer';
import * as Logger from 'effect/Logger';
import * as Atom from 'effect/reactivity/Atom';
import * as Reactivity from 'effect/reactivity/Reactivity';

import { isDefined } from '@rnw-community/shared';

import { testSyncRequestSignerLayer } from '../enable-banking/test-sync-request-signer';
import { fakeTransferConsolidationDrainerLayer } from '../fake/fake-transfer-consolidation-drainer.layer';

import { sleepMode } from './sleep-mode';
import { testDb } from './test-db';

import type * as Context from 'effect/Context';

const withInstantRateLimit = (clock: Clock.Clock): Clock.Clock => {
    let virtualOffsetMs = 0;

    return {
        currentTimeNanos: clock.currentTimeNanos,
        currentTimeNanosUnsafe: () => clock.currentTimeNanosUnsafe(),
        monotonicTimeNanos: clock.monotonicTimeNanos,
        monotonicTimeNanosUnsafe: () => clock.monotonicTimeNanosUnsafe(),
        currentTimeMillis: Effect.sync(() => Date.now() + virtualOffsetMs),
        currentTimeMillisUnsafe: () => Date.now() + virtualOffsetMs,
        sleep: (duration: Parameters<Clock.Clock['sleep']>[0]) => {
            if (sleepMode.isRateLimitInstant && !vi.isFakeTimers() && Duration.toMillis(duration) === MONOBANK_RATE_LIMIT_MS) {
                return Effect.andThen(
                    Effect.sync(() => {
                        virtualOffsetMs += Duration.toMillis(duration);
                    }),
                    Effect.yieldNow
                );
            }

            return clock.sleep(duration);
        }
    };
};

const platformLayer = Layer.mergeAll(
    makeTestPlatformLayer(testDb),
    Layer.succeed(BinanceRateLimitMs, 0),
    Layer.succeed(MonobankRetryBaseDelayMs, 0),
    testSyncRequestSignerLayer
);

const lazyAppServicesForTestsLayer = Layer.mergeAll(
    DatabaseExportService.layer,
    DatabaseImportService.layer,
    ExporterService.layer,
    ImporterService.layer,
    financeChatLayer,
    FinanceChatSessionService.layer,
    SpendingQueryService.layer,
    BalanceQueryService.layer,
    BudgetStatusQueryService.layer,
    RecurringQueryService.layer,
    UnpairedOwnCardTransferRepairService.layer,
    AccountReissueMergeService.layer,
    SyncRepairService.layer,
    OwnTransferRepairService.layer,
    SyncBalanceReconciliationService.layer,
    FileImportAccountService.layer,
    SyncOperationMetadataService.layer,
    PrivatbankCategoryMatcherService.layer,
    ErsteSyncService.layer,
    WiseStatementImportService.layer,
    PrivatbankSyncService.layer,
    SyncProviderRegistryService.layer,
    InzhurStatementReminderService.layer,
    InzhurSetupService.layer,
    InzhurOperationsImportService.layer,
    InzhurGainService.layer,
    ResyncService.layer
);

const servicesLayer = lazyAppServicesForTestsLayer.pipe(
    Layer.provideMerge(appServicesWithoutDrainerLayer),
    Layer.provideMerge(Layer.merge(fakeTransferConsolidationDrainerLayer, platformLayer))
);

const realDrainerServicesLayer = lazyAppServicesForTestsLayer.pipe(Layer.provideMerge(appServicesLayer), Layer.provideMerge(platformLayer));

export type Services = Layer.Success<typeof servicesLayer>;

export const liveStatements: string[] = [];

const livePlatformLayer = Layer.mergeAll(
    Layer.effect(
        Db,
        Effect.flatMap(DatabaseChangeService, databaseChangeService =>
            makeTestDatabase(testDb.$client, queryText => liveStatements.push(queryText), databaseChangeService.record)
        )
    ),
    Layer.effect(
        Db.TransactionBoundary,
        Effect.map(DatabaseChangeService, databaseChangeService => databaseChangeService.transactionBoundary)
    ),
    FetchHttpClient.layer,
    testSyncRequestSignerLayer,
    Logger.layer([])
).pipe(Layer.provideMerge(DatabaseChangeService.layer), Layer.provideMerge(Reactivity.layer));

export const liveAtomClock = Atom.make<Clock.Clock>(Clock.Clock.defaultValue());

const testAtomMemoMap = Layer.makeMemoMapUnsafe();

export const testAtomRuntime = Atom.context({ memoMap: testAtomMemoMap })(get =>
    lazyAppServicesForTestsLayer.pipe(
        Layer.provideMerge(appServicesWithoutDrainerLayer),
        Layer.provideMerge(Layer.merge(fakeTransferConsolidationDrainerLayer, livePlatformLayer)),
        Layer.provideMerge(Layer.succeed(Layer.CurrentMemoMap, testAtomMemoMap)),
        Layer.provideMerge(Layer.succeed(Clock.Clock, get(liveAtomClock)))
    )
);

let testContext: Context.Context<Services> | null = null;

const bindRuntime = <ROut extends Services, E>(layer: Layer.Layer<ROut, E>) =>
    Layer.effectDiscard(
        Effect.acquireRelease(
            Effect.tap(Effect.context<Services>(), context =>
                Effect.sync(() => {
                    testContext = context;
                })
            ),
            () =>
                Effect.sync(() => {
                    testContext = null;
                })
        )
    ).pipe(Layer.provideMerge(layer));

const bindAppRuntime = bindRuntime(servicesLayer);

export const TestClockLayer = bindAppRuntime;

export const RealDrainerTestClockLayer = bindRuntime(realDrainerServicesLayer);

export const TestLayer = bindAppRuntime.pipe(
    Layer.provideMerge(
        Layer.effect(
            Clock.Clock,
            Effect.sync(() => withInstantRateLimit(Clock.Clock.defaultValue()))
        )
    )
);

const requireTestContext = (): Context.Context<Services> => {
    if (!isDefined(testContext)) {
        throw new Error('appRuntime was used outside an it.effect test that provides TestLayer or TestClockLayer');
    }

    return testContext;
};

export const testRuntime = {
    runPromise: <A, E>(effect: Effect.Effect<A, E, Services>) => Effect.runPromiseWith(requireTestContext())(effect),
    runFork: <A, E>(effect: Effect.Effect<A, E, Services>) => Effect.runForkWith(requireTestContext())(effect)
};
