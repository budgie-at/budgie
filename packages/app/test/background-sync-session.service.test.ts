import { vi } from 'bun:test';

import { CloudSyncStatusEnum, SyncOutboxRepository } from '@budgie/cloud-sync';
import { SyncRepository } from '@budgie/contracts';
import { beforeEach, describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as FetchHttpClient from 'effect/http/FetchHttpClient';
import * as Layer from 'effect/Layer';
import * as Reactivity from 'effect/reactivity/Reactivity';
import * as TestClock from 'effect/testing/TestClock';

import { isDefined } from '@rnw-community/shared';

import { appAtomRegistry } from '../src/@generic/constant/app-atom-registry.constant';
import { Workload } from '../src/@generic/service/workload.service';
import { cloudSyncStatusAtom } from '../src/cloud-sync/constant/cloud-sync-status-atom.constant';
import { BackgroundSyncSessionService } from '../src/sync/service/background-sync-session.service';

import { buildPendingSync } from './fixture/build-pending-sync';
import { inertDbLayer } from './fixture/inert-db-layer';

import type { CloudSyncStatusInterface } from '@budgie/cloud-sync';
import type { SyncEntityInterface } from '@budgie/contracts';

const nativeState = vi.hoisted(() => {
    const expireListeners = new Set<() => void>();
    const appStateListeners = new Set<(state: string) => void>();
    const platform: { OS: 'ios' | 'android' } = { OS: 'ios' };

    return {
        expireListeners,
        appStateListeners,
        platform,
        appState: {
            currentState: 'active',
            addEventListener: vi.fn((_event: string, listener: (state: string) => void) => {
                appStateListeners.add(listener);

                return {
                    remove: vi.fn(() => {
                        appStateListeners.delete(listener);
                    })
                };
            })
        },
        backgroundSyncModule: {
            update: vi.fn((_title: string, _subtitle: string, _completed: number, _total: number, _forceRestart: boolean) =>
                Promise.resolve(true)
            ),
            stop: vi.fn(() => Promise.resolve(undefined)),
            addListener: vi.fn((event: string, listener: () => void) => {
                if (event === 'onExpire') {
                    expireListeners.add(listener);
                }

                return {
                    remove: vi.fn(() => {
                        expireListeners.delete(listener);
                    })
                };
            })
        }
    };
});

vi.mock('../modules/background-sync', () => ({ BackgroundSyncModule: nativeState.backgroundSyncModule }));
vi.mock('react-native', () => ({ AppState: nativeState.appState, Platform: nativeState.platform }));
vi.mock('@lingui/core/macro', () => ({ msg: (message: unknown) => message, t: (parts: TemplateStringsArray) => parts.join('') }));

const initialPendingSyncs: SyncEntityInterface[] = [];

const state = {
    pendingSyncs: initialPendingSyncs,
    pendingCloudUploads: 0,
    interruptBackgroundCalls: 0
};

const buildCloudSyncStatus = (overrides: Partial<CloudSyncStatusInterface> = {}): CloudSyncStatusInterface => ({
    status: CloudSyncStatusEnum.IDLE,
    lastSyncedAt: null,
    fetchedRecordCount: 0,
    isInitialFetchComplete: false,
    isQuotaExceeded: false,
    diagnostic: null,
    errorReason: null,
    ...overrides
});

const publishCloudStatus = (overrides: Partial<CloudSyncStatusInterface>, pendingUploads?: number) => {
    if (isDefined(pendingUploads)) {
        state.pendingCloudUploads = pendingUploads;
    }

    appAtomRegistry.set(cloudSyncStatusAtom, buildCloudSyncStatus(overrides));
};

const expectCloudWidgetCall = (callIndex: number, completed: number, total: number, forceRestart = false) => {
    expect(nativeState.backgroundSyncModule.update).toHaveBeenNthCalledWith(
        callIndex,
        'Syncing with iCloud',
        'Your data keeps syncing in the background',
        completed,
        total,
        forceRestart
    );
};

const emitNativeExpire = () => {
    nativeState.appState.currentState = 'background';
    nativeState.expireListeners.forEach(listener => void listener());
};

const emitAppActive = () => {
    nativeState.backgroundSyncModule.update.mockClear();
    nativeState.appState.currentState = 'active';
    nativeState.appStateListeners.forEach(listener => void listener('active'));
};

const expectNativeSessionRestarted = () => {
    expect(nativeState.backgroundSyncModule.update).toHaveBeenCalledWith(
        'Syncing bank history',
        'Your transactions keep importing in the background',
        0,
        0,
        true
    );
};

const workloadSpyLayer = Layer.effect(
    Workload,
    Effect.gen(function* () {
        const realWorkload = yield* Workload;

        return Workload.of({
            ...realWorkload,
            interruptBackground: Effect.tap(realWorkload.interruptBackground, () =>
                Effect.sync(() => {
                    state.interruptBackgroundCalls += 1;
                })
            )
        });
    })
).pipe(Layer.provide(Workload.layer));

const syncRepositoryLayer = Layer.mock(SyncRepository)({
    getAllPendingBackwardSyncs: Effect.sync(() => [...state.pendingSyncs])
});

const syncOutboxRepositoryLayer = Layer.mock(SyncOutboxRepository)({
    countPending: Effect.sync(() => state.pendingCloudUploads)
});

const baseLayer = Layer.mergeAll(Reactivity.layer, syncRepositoryLayer, syncOutboxRepositoryLayer, workloadSpyLayer).pipe(
    Layer.provideMerge(Layer.mergeAll(inertDbLayer, FetchHttpClient.layer))
);

const makeTestLayer = () =>
    Layer.effect(BackgroundSyncSessionService, BackgroundSyncSessionService.make).pipe(Layer.provideMerge(baseLayer));

const waitUntil = Effect.fnUntraced(function* (predicate: Effect.Effect<boolean>) {
    for (let attempt = 0; attempt < 50; attempt += 1) {
        if (yield* predicate) {
            return;
        }

        yield* TestClock.withLive(Effect.sleep(5));
    }
});

const expectCloudStoppedOnIdle = Effect.fnUntraced(function* (
    isActiveEffect: Effect.Effect<boolean>,
    overrides: Partial<CloudSyncStatusInterface>,
    pendingUploads?: number
) {
    publishCloudStatus({ status: CloudSyncStatusEnum.IDLE, ...overrides }, pendingUploads);
    yield* waitUntil(Effect.map(isActiveEffect, isActive => !isActive));

    expect(nativeState.backgroundSyncModule.stop).toHaveBeenCalledTimes(1);
    expect(yield* isActiveEffect).toBe(false);
});

describe('BackgroundSyncSessionService', () => {
    beforeEach(() => {
        state.pendingSyncs = [];
        state.pendingCloudUploads = 0;
        state.interruptBackgroundCalls = 0;
        appAtomRegistry.set(cloudSyncStatusAtom, buildCloudSyncStatus());
        nativeState.platform.OS = 'ios';
        nativeState.appState.currentState = 'active';
        nativeState.expireListeners.clear();
        nativeState.appStateListeners.clear();
        nativeState.backgroundSyncModule.update.mockReset();
        nativeState.backgroundSyncModule.update.mockImplementation(() => Promise.resolve(true));
        nativeState.backgroundSyncModule.stop.mockReset();
        nativeState.backgroundSyncModule.stop.mockImplementation(() => Promise.resolve(undefined));
        nativeState.backgroundSyncModule.addListener.mockClear();
        nativeState.appState.addEventListener.mockClear();
    });

    it.effect('starts an indeterminate native session on ensureActive(true) for pending FULL backward sync', () =>
        Effect.gen(function* () {
            state.pendingSyncs = [buildPendingSync({ backwardSyncLimitAt: null })];
            const session = yield* BackgroundSyncSessionService;

            const isActive = yield* session.ensureActive(true);

            expect(isActive).toBe(true);
            expect(yield* session.isActive).toBe(true);
            expectNativeSessionRestarted();
        }).pipe(Effect.provide(makeTestLayer()))
    );

    it.effect('computes determinate percentage progress for bounded depth backward sync', () =>
        Effect.gen(function* () {
            const forwardSyncFromAt = new Date('2026-06-01T00:00:00.000Z');
            const backwardSyncLimitAt = new Date('2026-05-01T00:00:00.000Z');
            const backwardSyncFromAt = new Date((forwardSyncFromAt.getTime() + backwardSyncLimitAt.getTime()) / 2);
            state.pendingSyncs = [buildPendingSync({ forwardSyncFromAt, backwardSyncLimitAt, backwardSyncFromAt })];
            const session = yield* BackgroundSyncSessionService;

            yield* session.ensureActive(false);

            expect(nativeState.backgroundSyncModule.update).toHaveBeenCalledTimes(1);
            const [[, , completed, total, forceRestart]] = nativeState.backgroundSyncModule.update.mock.calls;
            expect(total).toBe(100);
            expect(completed).toBeGreaterThan(0);
            expect(completed).toBeLessThan(100);
            expect(forceRestart).toBe(false);
        }).pipe(Effect.provide(makeTestLayer()))
    );

    it.effect('tracks real batch advancement for FULL sync without falsely incrementing on status updates', () =>
        Effect.gen(function* () {
            const firstCursor = new Date('2026-06-01T00:00:00.000Z');
            const secondCursor = new Date('2026-05-01T00:00:00.000Z');
            state.pendingSyncs = [buildPendingSync({ backwardSyncFromAt: firstCursor, backwardSyncLimitAt: null })];
            const session = yield* BackgroundSyncSessionService;

            yield* session.ensureActive(false);
            yield* session.ensureActive(false);

            state.pendingSyncs = [buildPendingSync({ backwardSyncFromAt: secondCursor, backwardSyncLimitAt: null })];
            yield* session.ensureActive(false);

            expect(nativeState.backgroundSyncModule.update.mock.calls[0]?.[2]).toBe(0);
            expect(nativeState.backgroundSyncModule.update.mock.calls[1]?.[2]).toBe(0);
            expect(nativeState.backgroundSyncModule.update.mock.calls[2]?.[2]).toBe(1);
        }).pipe(Effect.provide(makeTestLayer()))
    );

    it.effect('stops native session when pending backward syncs become empty and interrupts background only if previously active', () =>
        Effect.gen(function* () {
            const session = yield* BackgroundSyncSessionService;

            state.pendingSyncs = [buildPendingSync()];
            yield* session.ensureActive(true);
            expect(yield* session.isActive).toBe(true);

            nativeState.appState.currentState = 'background';
            state.pendingSyncs = [];
            yield* session.ensureActive(false);

            expect(nativeState.backgroundSyncModule.stop).toHaveBeenCalledTimes(1);
            expect(yield* session.isActive).toBe(false);
            expect(state.interruptBackgroundCalls).toBe(1);

            yield* session.ensureActive(false);

            expect(nativeState.backgroundSyncModule.stop).toHaveBeenCalledTimes(2);
            expect(yield* session.isActive).toBe(false);
            expect(state.interruptBackgroundCalls).toBe(1);
        }).pipe(Effect.provide(makeTestLayer()))
    );

    it.effect('handles native onExpire in the background by deactivating and interrupting background workload', () =>
        Effect.gen(function* () {
            state.pendingSyncs = [buildPendingSync()];
            const session = yield* BackgroundSyncSessionService;

            yield* session.start();
            yield* waitUntil(session.isActive);
            expect(yield* session.isActive).toBe(true);

            nativeState.appState.currentState = 'background';
            nativeState.expireListeners.forEach(listener => void listener());
            yield* waitUntil(Effect.map(session.isActive, isActive => !isActive));

            expect(yield* session.isActive).toBe(false);
            expect(state.interruptBackgroundCalls).toBe(1);
        }).pipe(Effect.provide(makeTestLayer()))
    );

    it.effect('restarts native session with forceRestart on foreground resume after onExpire when pending syncs remain', () =>
        Effect.gen(function* () {
            state.pendingSyncs = [buildPendingSync()];
            const session = yield* BackgroundSyncSessionService;

            yield* session.start();
            yield* waitUntil(session.isActive);

            emitNativeExpire();
            yield* waitUntil(Effect.map(session.isActive, isActive => !isActive));

            emitAppActive();
            yield* waitUntil(session.isActive);

            expect(yield* session.isActive).toBe(true);
            expectNativeSessionRestarted();
        }).pipe(Effect.provide(makeTestLayer()))
    );

    it.effect('interrupts background workload when native update flips active from true to false before onExpire', () =>
        Effect.gen(function* () {
            state.pendingSyncs = [buildPendingSync()];
            const session = yield* BackgroundSyncSessionService;

            yield* session.ensureActive(true);
            expect(yield* session.isActive).toBe(true);

            nativeState.appState.currentState = 'background';
            nativeState.backgroundSyncModule.update.mockResolvedValueOnce(false);
            const active = yield* session.ensureActive(false);

            expect(active).toBe(false);
            expect(yield* session.isActive).toBe(false);
            expect(state.interruptBackgroundCalls).toBe(1);
        }).pipe(Effect.provide(makeTestLayer()))
    );

    it.effect('sends 10-second progress heartbeats while active on iOS and stops on completion', () =>
        Effect.gen(function* () {
            state.pendingSyncs = [buildPendingSync({ backwardSyncLimitAt: null })];
            const session = yield* BackgroundSyncSessionService;

            yield* session.start();
            yield* waitUntil(session.isActive);
            nativeState.backgroundSyncModule.update.mockClear();

            yield* TestClock.adjust('10 seconds');
            expect(nativeState.backgroundSyncModule.update).toHaveBeenCalledTimes(1);

            yield* TestClock.adjust('10 seconds');
            expect(nativeState.backgroundSyncModule.update).toHaveBeenCalledTimes(2);

            state.pendingSyncs = [];
            yield* TestClock.adjust('10 seconds');
            expect(nativeState.backgroundSyncModule.stop).toHaveBeenCalledTimes(1);
            expect(yield* session.isActive).toBe(false);

            yield* TestClock.adjust('20 seconds');
            expect(nativeState.backgroundSyncModule.update).toHaveBeenCalledTimes(2);
        }).pipe(Effect.provide(makeTestLayer()))
    );

    it.effect('does not run iOS progress heartbeat on Android', () =>
        Effect.gen(function* () {
            nativeState.platform.OS = 'android';
            state.pendingSyncs = [buildPendingSync({ backwardSyncLimitAt: null })];
            const session = yield* BackgroundSyncSessionService;

            yield* session.ensureActive(true);
            yield* TestClock.adjust('30 seconds');
            expect(nativeState.backgroundSyncModule.update).toHaveBeenCalledTimes(1);
        }).pipe(Effect.provide(makeTestLayer()))
    );

    it.effect('stops the iOS progress heartbeat when native onExpire fires', () =>
        Effect.gen(function* () {
            state.pendingSyncs = [buildPendingSync()];
            const session = yield* BackgroundSyncSessionService;

            yield* session.start();
            yield* waitUntil(session.isActive);
            for (const listener of nativeState.expireListeners) {
                listener();
            }
            yield* waitUntil(Effect.map(session.isActive, Boolean).pipe(Effect.map(active => !active)));

            nativeState.backgroundSyncModule.update.mockClear();
            yield* TestClock.adjust('30 seconds');
            expect(nativeState.backgroundSyncModule.update).not.toHaveBeenCalled();
        }).pipe(Effect.provide(makeTestLayer()))
    );

    it.effect('keeps a single iOS progress heartbeat when ensureActive is called repeatedly', () =>
        Effect.gen(function* () {
            state.pendingSyncs = [buildPendingSync({ backwardSyncLimitAt: null })];
            const session = yield* BackgroundSyncSessionService;

            yield* session.ensureActive(true);
            yield* session.ensureActive(false);
            nativeState.backgroundSyncModule.update.mockClear();

            for (const expectedCalls of [1, 2]) {
                yield* TestClock.adjust('10 seconds');
                expect(nativeState.backgroundSyncModule.update).toHaveBeenCalledTimes(expectedCalls);
            }
        }).pipe(Effect.provide(makeTestLayer()))
    );

    it.effect('does not start native widget for small everyday iCloud syncs below threshold', () =>
        Effect.gen(function* () {
            const session = yield* BackgroundSyncSessionService;

            yield* session.start();
            publishCloudStatus({ status: CloudSyncStatusEnum.SYNCING, isInitialFetchComplete: true }, 5);
            yield* TestClock.withLive(Effect.sleep(20));

            expect(yield* session.isActive).toBe(false);
            expect(nativeState.backgroundSyncModule.update).not.toHaveBeenCalled();
            expect(nativeState.backgroundSyncModule.stop).not.toHaveBeenCalled();
        }).pipe(Effect.provide(makeTestLayer()))
    );

    it.effect('tracks determinate iCloud upload progress across threshold drop and stops when idle', () =>
        Effect.gen(function* () {
            const session = yield* BackgroundSyncSessionService;

            yield* session.start();
            publishCloudStatus({ status: CloudSyncStatusEnum.SYNCING, isInitialFetchComplete: true }, 100);
            yield* waitUntil(Effect.sync(() => nativeState.backgroundSyncModule.update.mock.calls.length === 1));
            expectCloudWidgetCall(1, 0, 100);

            publishCloudStatus({ status: CloudSyncStatusEnum.SYNCING, isInitialFetchComplete: true }, 40);
            yield* waitUntil(Effect.sync(() => nativeState.backgroundSyncModule.update.mock.calls.length === 2));
            expectCloudWidgetCall(2, 60, 100);

            publishCloudStatus({ status: CloudSyncStatusEnum.SYNCING, isInitialFetchComplete: true }, 10);
            yield* waitUntil(Effect.sync(() => nativeState.backgroundSyncModule.update.mock.calls.length === 3));
            expectCloudWidgetCall(3, 90, 100);

            yield* expectCloudStoppedOnIdle(session.isActive, { isInitialFetchComplete: true }, 0);
        }).pipe(Effect.provide(makeTestLayer()))
    );

    it.effect('shows indeterminate progress for initial iCloud fetch and stops when idle', () =>
        Effect.gen(function* () {
            const session = yield* BackgroundSyncSessionService;

            yield* session.start();
            publishCloudStatus({ status: CloudSyncStatusEnum.SYNCING, isInitialFetchComplete: false, fetchedRecordCount: 15 }, 0);
            yield* waitUntil(Effect.sync(() => nativeState.backgroundSyncModule.update.mock.calls.length === 1));
            expectCloudWidgetCall(1, 15, 0);

            publishCloudStatus({ status: CloudSyncStatusEnum.SYNCING, isInitialFetchComplete: false, fetchedRecordCount: 45 });
            yield* waitUntil(Effect.sync(() => nativeState.backgroundSyncModule.update.mock.calls.length === 2));
            expectCloudWidgetCall(2, 45, 0);

            yield* expectCloudStoppedOnIdle(session.isActive, { isInitialFetchComplete: true, fetchedRecordCount: 45 });
        }).pipe(Effect.provide(makeTestLayer()))
    );

    it.effect('prioritizes bank sync over iCloud sync and transitions seamlessly without stopping when bank finishes', () =>
        Effect.gen(function* () {
            state.pendingSyncs = [buildPendingSync({ backwardSyncLimitAt: null })];
            publishCloudStatus({ status: CloudSyncStatusEnum.SYNCING, isInitialFetchComplete: true }, 100);
            const session = yield* BackgroundSyncSessionService;

            yield* session.ensureActive(false);

            expect(nativeState.backgroundSyncModule.update).toHaveBeenNthCalledWith(
                1,
                'Syncing bank history',
                'Your transactions keep importing in the background',
                0,
                0,
                false
            );

            state.pendingSyncs = [];
            state.pendingCloudUploads = 40;
            yield* session.ensureActive(false);

            expect(nativeState.backgroundSyncModule.stop).not.toHaveBeenCalled();
            expectCloudWidgetCall(2, 60, 100);
        }).pipe(Effect.provide(makeTestLayer()))
    );

    it.effect('does not start native widget for iCloud sync on Android', () =>
        Effect.gen(function* () {
            nativeState.platform.OS = 'android';
            publishCloudStatus({ status: CloudSyncStatusEnum.SYNCING, isInitialFetchComplete: false, fetchedRecordCount: 15 }, 100);
            const session = yield* BackgroundSyncSessionService;

            const isActive = yield* session.ensureActive(false);

            expect(isActive).toBe(false);
            expect(nativeState.backgroundSyncModule.update).not.toHaveBeenCalled();
        }).pipe(Effect.provide(makeTestLayer()))
    );

    it.effect('restarts active iCloud widget with forceRestart on foreground resume', () =>
        Effect.gen(function* () {
            const session = yield* BackgroundSyncSessionService;

            yield* session.start();
            publishCloudStatus({ status: CloudSyncStatusEnum.SYNCING, isInitialFetchComplete: true }, 100);
            yield* waitUntil(session.isActive);

            emitNativeExpire();
            yield* waitUntil(Effect.map(session.isActive, isActive => !isActive));

            state.pendingCloudUploads = 15;
            emitAppActive();
            yield* waitUntil(session.isActive);

            expect(yield* session.isActive).toBe(true);
            expectCloudWidgetCall(1, 85, 100, true);
        }).pipe(Effect.provide(makeTestLayer()))
    );
});
