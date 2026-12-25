import { vi } from 'bun:test';

import { InzhurManualPurchaseService } from '@budgie/sync';
import { beforeEach, describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Exit from 'effect/Exit';
import * as Layer from 'effect/Layer';

import { appAtomRegistry } from '../src/@generic/constant/app-atom-registry.constant';
import { inzhurDismissedTopUpsAtom } from '../src/inzhur/constant/inzhur-dismissed-top-ups-atom.constant';
import { InzhurPendingTopUpService } from '../src/inzhur/service/inzhur-pending-top-up.service';

import { inertDbLayer } from './fixture/inert-db-layer';

const storageState = vi.hoisted(() => ({
    openCount: 0,
    getCount: 0,
    setCount: 0,
    pendingTopUpsCount: 0,
    failNextReads: 0,
    data: new Map<string, string>()
}));

vi.mock('react-native', () => import('./fixture/react-native-module'));
vi.mock('@lingui/core', () => ({ i18n: { locale: 'en', _: (descriptor: { readonly message?: string }) => descriptor.message ?? '' } }));
vi.mock('@lingui/core/macro', () => ({ msg: (parts: TemplateStringsArray) => ({ message: parts.join('') }) }));
vi.mock('expo-notifications', () => ({
    AndroidImportance: { DEFAULT: 3 },
    getPermissionsAsync: () => Promise.resolve({ granted: false }),
    requestPermissionsAsync: () => Promise.resolve({ granted: false }),
    scheduleNotificationAsync: () => Promise.resolve(''),
    setNotificationChannelAsync: () => Promise.resolve(null)
}));
vi.mock('@op-engineering/op-sqlite', () => ({
    Storage: class {
        constructor() {
            storageState.openCount += 1;
        }

        getItem(key: string) {
            storageState.getCount += 1;

            if (storageState.failNextReads > 0) {
                storageState.failNextReads -= 1;

                return Promise.reject(new Error('storage read failed'));
            }

            return Promise.resolve(storageState.data.get(key) ?? null);
        }

        setItem(key: string, value: string) {
            storageState.setCount += 1;
            storageState.data.set(key, value);

            return Promise.resolve();
        }

        closeSync() {
            return undefined;
        }
    }
}));

const serviceLayer = Layer.effect(InzhurPendingTopUpService, InzhurPendingTopUpService.make).pipe(
    Layer.provide(
        Layer.mock(InzhurManualPurchaseService)({
            findPendingTopUps: () =>
                Effect.succeed(
                    storageState.pendingTopUpsCount > 0
                        ? [
                              {
                                  transactionId: 1,
                                  externalId: 'ext-1',
                                  operatedAt: new Date(),
                                  amount: 100,
                                  spentAmount: 0,
                                  remainingAmount: 100
                              }
                          ]
                        : []
                )
        })
    )
);

describe('InzhurPendingTopUpService lazy storage', () => {
    beforeEach(() => {
        storageState.openCount = 0;
        storageState.getCount = 0;
        storageState.setCount = 0;
        storageState.pendingTopUpsCount = 0;
        storageState.failNextReads = 0;
        storageState.data.clear();
        appAtomRegistry.set(inzhurDismissedTopUpsAtom, []);
    });

    it.effect('does not open sqlite storage during service creation or empty remind', () =>
        Effect.gen(function* () {
            const service = yield* InzhurPendingTopUpService;

            expect(storageState.openCount).toBe(0);
            expect(storageState.getCount).toBe(0);

            yield* service.remind();

            expect(storageState.openCount).toBe(0);
            expect(storageState.getCount).toBe(0);
        }).pipe(Effect.provide([serviceLayer, inertDbLayer]))
    );

    it.effect('opens storage lazily on first dismiss or ensureDismissedLoaded and updates atom', () =>
        Effect.gen(function* () {
            storageState.data.set('@budgie:inzhur-dismissed-top-ups', '["ext-0"]');
            const service = yield* InzhurPendingTopUpService;

            expect(storageState.openCount).toBe(0);

            expect(yield* service.ensureDismissedLoaded()).toEqual(['ext-0']);
            expect(storageState.openCount).toBe(1);
            expect(storageState.getCount).toBe(1);
            expect(appAtomRegistry.get(inzhurDismissedTopUpsAtom)).toEqual(['ext-0']);

            yield* service.dismiss('ext-1');

            expect(storageState.openCount).toBe(1);
            expect(storageState.setCount).toBe(1);
            expect(appAtomRegistry.get(inzhurDismissedTopUpsAtom)).toEqual(['ext-0', 'ext-1']);
        }).pipe(Effect.provide(serviceLayer))
    );

    it.effect('does not cache failed dismissal read as loaded and preserves stored IDs on retry', () =>
        Effect.gen(function* () {
            storageState.data.set('@budgie:inzhur-dismissed-top-ups', '["ext-0"]');
            storageState.failNextReads = 2;
            const service = yield* InzhurPendingTopUpService;

            expect(yield* service.ensureDismissedLoaded()).toEqual([]);
            expect(storageState.getCount).toBe(1);

            const failedDismiss = yield* Effect.exit(service.dismiss('ext-1'));

            expect(Exit.isFailure(failedDismiss)).toBe(true);
            expect(storageState.getCount).toBe(2);
            expect(storageState.setCount).toBe(0);
            expect(storageState.data.get('@budgie:inzhur-dismissed-top-ups')).toBe('["ext-0"]');

            expect(yield* service.ensureDismissedLoaded()).toEqual(['ext-0']);
            expect(storageState.getCount).toBe(3);

            yield* service.dismiss('ext-1');

            expect(storageState.setCount).toBe(1);
            expect(appAtomRegistry.get(inzhurDismissedTopUpsAtom)).toEqual(['ext-0', 'ext-1']);
            expect(storageState.data.get('@budgie:inzhur-dismissed-top-ups')).toBe('["ext-0","ext-1"]');
        }).pipe(Effect.provide(serviceLayer))
    );
});
