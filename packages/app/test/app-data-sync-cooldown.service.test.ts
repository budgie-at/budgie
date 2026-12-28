import { vi } from 'bun:test';

import { BudgetPeriodCloseService, BudgetRepository } from '@budgie/budget';
import { AccountBalanceIncrementalService } from '@budgie/ledger';
import { RecurringRefreshService } from '@budgie/recurring';
import { BinanceSyncService, EnableBankingSyncService, MonobankSyncService, SyncWorkload } from '@budgie/sync';
import { beforeEach, describe, expect, it } from '@effect/vitest';
import * as Deferred from 'effect/Deferred';
import * as Effect from 'effect/Effect';
import * as Fiber from 'effect/Fiber';
import * as FetchHttpClient from 'effect/http/FetchHttpClient';
import * as Layer from 'effect/Layer';
import * as Stream from 'effect/Stream';
import * as SubscriptionRef from 'effect/SubscriptionRef';
import * as TestClock from 'effect/testing/TestClock';

import { Workload } from '../src/@generic/service/workload.service';
import { ExchangeRateBackgroundService } from '../src/exchange-rate/service/exchange-rate-background.service';
import { RecurringReminderService } from '../src/recurring/service/recurring-reminder.service';
import { SiriCatalogService } from '../src/siri/service/siri-catalog.service';
import { AppDataSyncService } from '../src/sync/service/app-data-sync.service';
import { WalletCaptureImportService } from '../src/wallet-capture/service/wallet-capture-import.service';
import { WalletCaptureNativeService } from '../src/wallet-capture/service/wallet-capture-native.service';

import { inertDbLayer } from './fixture/inert-db-layer';

const syncState = vi.hoisted(() => ({
    hasQueuedUserWork: false
}));

let siriPublishEffect: Effect.Effect<void> = Effect.void;

vi.mock('@lingui/core/macro', () => ({ msg: (message: unknown) => message, t: (parts: TemplateStringsArray) => parts.join('') }));
vi.mock('../src/exchange-rate/service/exchange-rate-background.service', async () => ({
    ExchangeRateBackgroundService: (await import('./fixture/mock-modules')).tagModule('AppDataSyncTestExchangeRate')
}));
vi.mock('../src/recurring/service/recurring-reminder.service', async () => ({
    RecurringReminderService: (await import('./fixture/mock-modules')).tagModule('AppDataSyncTestRecurringReminder')
}));
vi.mock('../src/siri/service/siri-catalog.service', async () => ({
    SiriCatalogService: (await import('./fixture/mock-modules')).tagModule('AppDataSyncTestSiri')
}));
vi.mock('../src/wallet-capture/service/wallet-capture-import.service', async () => ({
    WalletCaptureImportService: (await import('./fixture/mock-modules')).tagModule('AppDataSyncTestWalletImport')
}));
vi.mock('../src/wallet-capture/service/wallet-capture-native.service', async () => ({
    WalletCaptureNativeService: (await import('./fixture/mock-modules')).tagModule('AppDataSyncTestWalletNative')
}));

const appDataSyncTestLayer = Layer.effect(AppDataSyncService, AppDataSyncService.make).pipe(
    Layer.provideMerge(
        Layer.mergeAll(
            inertDbLayer,
            FetchHttpClient.layer,
            Layer.unwrap(
                Effect.map(SubscriptionRef.make(0), foregroundCount =>
                    Layer.mock(Workload)({
                        foregroundCount,
                        hasQueuedUserWork: Effect.sync(() => syncState.hasQueuedUserWork),
                        schedule: () => Effect.void
                    })
                )
            ),
            Layer.mock(AccountBalanceIncrementalService)({ updateAllBalances: () => Effect.succeed(0) }),
            Layer.mock(ExchangeRateBackgroundService)({ sync: Effect.void }),
            Layer.mock(BudgetRepository)({ findMain: Effect.undefined }),
            Layer.mock(BudgetPeriodCloseService)({}),
            Layer.mock(SyncWorkload)({}),
            Layer.mock(MonobankSyncService)({
                syncAvailable: Effect.void,
                requestSync: () => Effect.void,
                syncCompletion: Effect.succeed(true)
            }),
            Layer.mock(BinanceSyncService)({ sync: () => Effect.succeed(true) }),
            Layer.mock(EnableBankingSyncService)({ sync: () => Effect.succeed(true) }),
            Layer.mock(WalletCaptureImportService)({ drain: () => Effect.succeed([]) }),
            Layer.mock(WalletCaptureNativeService)({ captureInvocations: Stream.empty }),
            Layer.mock(RecurringRefreshService)({ refresh: () => Effect.succeed(0) }),
            Layer.mock(RecurringReminderService)({ reschedule: () => Effect.void }),
            Layer.mock(SiriCatalogService)({ publish: () => Effect.suspend(() => siriPublishEffect) })
        )
    )
);

describe('AppDataSyncService foreground cooldown', () => {
    beforeEach(() => {
        syncState.hasQueuedUserWork = false;
        siriPublishEffect = Effect.void;
    });

    it.effect('seeds foreground cooldown on completed sync and clears it after 60 seconds', () =>
        Effect.gen(function* () {
            const service = yield* AppDataSyncService;

            expect(yield* service.isWithinForegroundCooldown).toBe(false);

            const isComplete = yield* service.sync();
            expect(isComplete).toBe(true);
            expect(yield* service.isWithinForegroundCooldown).toBe(true);

            yield* TestClock.adjust('59 seconds');
            expect(yield* service.isWithinForegroundCooldown).toBe(true);

            yield* TestClock.adjust('1 second');
            expect(yield* service.isWithinForegroundCooldown).toBe(false);
        }).pipe(Effect.provide(appDataSyncTestLayer))
    );

    it.effect('does not seed foreground cooldown when sync exits early due to queued user work', () =>
        Effect.gen(function* () {
            syncState.hasQueuedUserWork = true;
            const service = yield* AppDataSyncService;

            const isComplete = yield* service.sync();
            expect(isComplete).toBe(false);
            expect(yield* service.isWithinForegroundCooldown).toBe(false);
        }).pipe(Effect.provide(appDataSyncTestLayer))
    );

    it.effect('does not seed foreground cooldown when sync is interrupted during Siri publication', () =>
        Effect.gen(function* () {
            const publishStarted = yield* Deferred.make<void>();
            const neverFinish = yield* Deferred.make<void>();

            siriPublishEffect = Deferred.succeed(publishStarted, undefined).pipe(Effect.andThen(Deferred.await(neverFinish)));

            const service = yield* AppDataSyncService;
            const syncFiber = yield* Effect.forkChild(service.sync());

            yield* Deferred.await(publishStarted);
            yield* Fiber.interrupt(syncFiber);

            expect(yield* service.isWithinForegroundCooldown).toBe(false);
        }).pipe(Effect.provide(appDataSyncTestLayer))
    );
});
