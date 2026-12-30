import { vi } from 'bun:test';

import { AccountRepository, DEFAULT_SETTINGS, SettingsRepository, TransactionRepository } from '@budgie/contracts';
import { TransactionService } from '@budgie/ledger';
import { TransferConsolidationDrainerService } from '@budgie/sync';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Reactivity from 'effect/reactivity/Reactivity';

import { WalletCaptureReactivityKeyEnum } from '../src/wallet-capture/enum/wallet-capture-reactivity-key.enum';
import { WalletCaptureImportService } from '../src/wallet-capture/service/wallet-capture-import.service';
import { WalletCaptureNativeService } from '../src/wallet-capture/service/wallet-capture-native.service';
import { WalletCaptureTransactionService } from '../src/wallet-capture/service/wallet-capture-transaction.service';

import { buildAccount } from './fixture/build-account';
import { inertDbLayer } from './fixture/inert-db-layer';

import type { WalletCaptureNativeRecordInterface } from '../src/wallet-capture/interface/wallet-capture-native-record.interface';

vi.mock('react-native', () => import('./fixture/react-native-module'));
vi.mock('expo-app-intents', () => ({}));
vi.mock('@lingui/core/macro', () => ({ msg: (message: unknown) => message, t: (parts: TemplateStringsArray) => parts.join('') }));
vi.mock('../src/wallet-capture/service/wallet-capture-native.service', async () => ({
    WalletCaptureNativeService: (await import('./fixture/mock-modules')).tagModule('WalletCaptureTestNative')
}));
vi.mock('../src/wallet-capture/service/wallet-capture-transaction.service', async () => ({
    WalletCaptureTransactionService: (await import('./fixture/mock-modules')).tagModule('WalletCaptureTestTransaction')
}));

const makeCapture = (captureId: string): WalletCaptureNativeRecordInterface => ({
    captureId,
    amount: 12.5,
    currency: 'USD',
    merchant: 'Coffee Shop',
    cardName: 'Visa',
    accountId: 1,
    capturedAt: '2026-05-01T10:00:00.000Z'
});

const makeAccount = () => buildAccount({ title: 'Visa', titleSearch: 'visa' });

const makeTestLayer = (capturesRef: { current: WalletCaptureNativeRecordInterface[] }) => {
    const counters = { findImportedIds: 0, invalidations: 0, acknowledged: 0 };

    const reactivityLayer = Layer.effect(
        Reactivity.Reactivity,
        Effect.gen(function* () {
            const base = yield* Reactivity.Reactivity;

            return Reactivity.Reactivity.of({
                ...base,
                invalidate: keys =>
                    Effect.sync(() => {
                        if (Array.isArray(keys) && keys.includes(WalletCaptureReactivityKeyEnum.CAPTURES)) {
                            counters.invalidations += 1;
                        }
                    }).pipe(Effect.andThen(base.invalidate(keys)))
            });
        })
    ).pipe(Layer.provide(Reactivity.layer));

    const serviceLayer = Layer.effect(WalletCaptureImportService, WalletCaptureImportService.make).pipe(
        Layer.provideMerge(inertDbLayer),
        Layer.provide([
            reactivityLayer,
            Layer.mock(AccountRepository)({
                findById: () => Effect.succeed(makeAccount()),
                findOwnActiveAccounts: Effect.succeed([makeAccount()])
            }),
            Layer.mock(SettingsRepository)({ getSettings: () => Effect.succeed(DEFAULT_SETTINGS) }),
            Layer.mock(TransactionRepository)({ findPotentialExpenseDuplicate: () => Effect.succeed(null) }),
            Layer.mock(TransactionService)({
                findIdMapByExternalSource: () =>
                    Effect.sync(() => {
                        counters.findImportedIds += 1;

                        return new Map<string, number>();
                    })
            }),
            Layer.mock(WalletCaptureNativeService)({
                getCaptures: () => Effect.sync(() => capturesRef.current),
                acknowledgeCaptures: ids =>
                    Effect.sync(() => {
                        counters.acknowledged += ids.length;
                    })
            }),
            Layer.mock(WalletCaptureTransactionService)({
                resolveAccountAmount: () => Effect.succeed({ amount: 12.5, exchangeRate: 1 }),
                createCaptureTransaction: () => Effect.succeed(101),
                applyRulesToExistingCaptureTransaction: () => Effect.void
            }),
            Layer.mock(TransferConsolidationDrainerService)({ enqueue: () => Effect.void })
        ])
    );

    return { counters, serviceLayer };
};

describe('WalletCaptureImportService.drain', () => {
    it.live('skips findImportedIds while preserving reactivity invalidation when no captures exist', () => {
        const current: WalletCaptureNativeRecordInterface[] = [];
        const capturesRef = { current };
        const { counters, serviceLayer } = makeTestLayer(capturesRef);

        return Effect.gen(function* () {
            const service = yield* WalletCaptureImportService;

            const emptyResult = yield* service.drain();
            expect(emptyResult).toEqual([]);
            expect(counters.findImportedIds).toBe(0);
            expect(counters.invalidations).toBe(1);

            capturesRef.current = [makeCapture('cap-1')];
            const importedResult = yield* service.drain();
            expect(importedResult).toEqual([]);
            expect(counters.findImportedIds).toBe(1);
            expect(counters.acknowledged).toBe(1);
            expect(counters.invalidations).toBe(2);
        }).pipe(Effect.provide(serviceLayer));
    });
});
