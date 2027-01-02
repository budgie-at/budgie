import { vi } from 'bun:test';
import { createSign, generateKeyPairSync } from 'node:crypto';

import { BankIntegrationRepository } from '@budgie/contracts';
import {
    EnableBankingCallbackError,
    EnableBankingCallbackFailureEnum,
    EnableBankingSyncService,
    SyncDeferredError,
    SyncRequestSigner,
    SyncUnauthorizedError
} from '@budgie/sync';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Fiber from 'effect/Fiber';
import * as FetchHttpClient from 'effect/http/FetchHttpClient';
import * as Layer from 'effect/Layer';

import { isDefined } from '@rnw-community/shared';

import { ENABLE_BANKING_RELAY_URL } from '../src/sync/constant/enable-banking-relay-url.constant';
import { EnableBankingSetupErrorReasonEnum } from '../src/sync/enum/enable-banking-setup-error-reason.enum';
import { syncRequestSignerLayer } from '../src/sync/layer/sync-request-signer.layer';
import { EnableBankingConnectionService } from '../src/sync/service/enable-banking-connection.service';
import { EnableBankingSecureStore } from '../src/sync/service/enable-banking-secure-store.service';
import { parseEnableBankingPem } from '../src/sync/utils/parse-enable-banking-pem.util';

import { secrets } from './fixture/expo-secure-store-fake';
import { inertDbLayer } from './fixture/inert-db-layer';

import type { EnableBankingPendingAuthorizationInterface } from '@budgie/sync';

const harness = vi.hoisted(() => {
    const state: {
        platform: string;
        authUrl: string;
        openBrowserCalls: string[];
        openUrlCalls: string[];
        dismissCalls: number;
        failWebBrowser: boolean;
        failOpenUrl: boolean;
        pending: EnableBankingPendingAuthorizationInterface | null;
        isStateMismatch: boolean;
        resolveBrowser: ((result: { readonly type: string }) => void) | null;
        removedKeys: string[];
        failSecureStore: boolean;
    } = {
        platform: 'ios',
        authUrl: 'https://auth.enablebanking.com/ais/start?sessionid=test-session',
        openBrowserCalls: [],
        openUrlCalls: [],
        dismissCalls: 0,
        failWebBrowser: false,
        failOpenUrl: false,
        pending: null,
        isStateMismatch: false,
        resolveBrowser: null,
        removedKeys: [],
        failSecureStore: false
    };

    return state;
});

vi.mock('react-native', () => ({
    Platform: {
        get OS() {
            return harness.platform;
        }
    },
    Linking: {
        openURL: (url: string) => {
            harness.openUrlCalls.push(url);

            return harness.failOpenUrl ? Promise.reject(new Error('No browser')) : Promise.resolve();
        }
    }
}));

vi.mock('expo-web-browser', () => ({
    WebBrowserResultType: { CANCEL: 'cancel', DISMISS: 'dismiss', OPENED: 'opened', LOCKED: 'locked' },
    openBrowserAsync: (url: string) => {
        harness.openBrowserCalls.push(url);

        if (harness.failWebBrowser) {
            return Promise.reject(new Error('No custom tabs'));
        }

        const { promise, resolve } = Promise.withResolvers<{ readonly type: string }>();
        harness.resolveBrowser = resolve;

        return promise;
    },
    dismissBrowser: () => {
        harness.dismissCalls += 1;
        harness.resolveBrowser?.({ type: 'dismiss' });
        harness.resolveBrowser = null;

        return Promise.resolve({ type: 'dismiss' });
    }
}));

vi.mock('@lingui/core/macro', () => ({ msg: (message: unknown) => message, t: (parts: TemplateStringsArray) => parts.join('') }));
vi.mock('expo-document-picker', () => ({}));
vi.mock('expo-file-system', () => import('./fixture/expo-file-system-fake'));
vi.mock('expo-secure-store', async () => {
    const fake = await import('./fixture/expo-secure-store-fake');

    return {
        ...fake,
        getItemAsync: (key: string) => (harness.failSecureStore ? Promise.reject(new Error('Locked')) : fake.getItemAsync(key))
    };
});

const BANK = { name: 'Trade Republic', country: 'DE', maximumConsentValiditySeconds: 7_776_000 };

const PENDING: EnableBankingPendingAuthorizationInterface = {
    state: 'state-1',
    applicationId: 'app-1',
    aspspName: 'Trade Republic',
    aspspCountry: 'DE',
    integrationId: null,
    connectAccountId: null,
    callbackUrl: 'budgie://enable-banking/callback',
    expiresAtMs: Date.now() + 60_000
};

const makeConnectionLayer = () =>
    Layer.mergeAll(
        inertDbLayer,
        FetchHttpClient.layer,
        Layer.effect(EnableBankingConnectionService, EnableBankingConnectionService.make).pipe(
            Layer.provide([
                Layer.mock(EnableBankingSecureStore)({
                    savePending: pending =>
                        Effect.sync(() => {
                            harness.pending = pending;
                        }),
                    readPending: () => Effect.sync(() => harness.pending),
                    readLastApplicationId: Effect.succeed('app-validated'),
                    readKey: applicationId => Effect.succeed(applicationId === 'app-validated' ? 'pem' : null),
                    saveKey: () => Effect.void,
                    saveLastApplicationId: () => Effect.void,
                    removeKey: applicationId =>
                        Effect.sync(() => {
                            harness.removedKeys.push(applicationId);
                        }),
                    removePending: Effect.sync(() => {
                        harness.pending = null;
                    })
                }),
                Layer.mock(EnableBankingSyncService)({
                    listApplicationIds: Effect.succeed(['app-connected']),
                    validateCredentials: () => Effect.succeed({ isActive: true, redirectUrls: [ENABLE_BANKING_RELAY_URL] }),
                    forgetCredentials: () => Effect.void,
                    startAuthorization: () => Effect.succeed({ url: harness.authUrl, pending: PENDING }),
                    resolveCallbackCode: () =>
                        harness.isStateMismatch
                            ? EnableBankingCallbackError.make({ failure: EnableBankingCallbackFailureEnum.STATE_MISMATCH })
                            : Effect.succeed('auth-code'),
                    completeAuthorization: () =>
                        Effect.succeed({
                            token: 'token-1',
                            integrationId: null,
                            accounts: [],
                            previews: [],
                            connectChoices: null
                        })
                }),
                Layer.mock(BankIntegrationRepository)({})
            ])
        )
    );

const resetHarness = (overrides: Partial<typeof harness> = {}) => {
    harness.platform = 'ios';
    harness.authUrl = 'https://auth.enablebanking.com/ais/start?sessionid=test-session';
    harness.openBrowserCalls = [];
    harness.openUrlCalls = [];
    harness.dismissCalls = 0;
    harness.failWebBrowser = false;
    harness.failOpenUrl = false;
    harness.pending = null;
    harness.isStateMismatch = false;
    harness.resolveBrowser = null;
    harness.removedKeys = [];
    harness.failSecureStore = false;
    Object.assign(harness, overrides);
};

describe('EnableBankingConnectionService', () => {
    it.effect('opens HTTPS authorization in the in-app browser on iOS', () =>
        Effect.gen(function* () {
            resetHarness();
            const connection = yield* EnableBankingConnectionService;

            yield* connection.begin('app-1', BANK, null).pipe(Effect.asVoid);

            expect(harness.openBrowserCalls).toEqual([harness.authUrl]);
            expect(harness.openUrlCalls).toEqual([]);
        }).pipe(Effect.provide(makeConnectionLayer()))
    );

    it.effect('opens authorization through Linking on Android', () =>
        Effect.gen(function* () {
            resetHarness({ platform: 'android' });
            const connection = yield* EnableBankingConnectionService;

            yield* connection.begin('app-1', BANK, null).pipe(Effect.asVoid);

            expect(harness.openUrlCalls).toEqual([harness.authUrl]);
            expect(harness.openBrowserCalls).toEqual([]);
        }).pipe(Effect.provide(makeConnectionLayer()))
    );

    it.effect('falls back to the default browser when the in-app browser fails', () =>
        Effect.gen(function* () {
            resetHarness({ failWebBrowser: true });
            const connection = yield* EnableBankingConnectionService;

            yield* connection.begin('app-1', BANK, null).pipe(Effect.asVoid);
            yield* Effect.yieldNow;

            expect(harness.openUrlCalls).toEqual([harness.authUrl]);
        }).pipe(Effect.provide(makeConnectionLayer()))
    );

    it.effect('reports the failure when neither browser opens', () =>
        Effect.gen(function* () {
            resetHarness({ failWebBrowser: true, failOpenUrl: true });
            const connection = yield* EnableBankingConnectionService;

            const browserSession = yield* connection.begin('app-1', BANK, null);
            const error = yield* Effect.flip(isDefined(browserSession) ? Fiber.join(browserSession) : Effect.void);

            expect(error.reason).toBe(EnableBankingSetupErrorReasonEnum.BROWSER_UNAVAILABLE);
        }).pipe(Effect.provide(makeConnectionLayer()))
    );

    it.effect('finds a validated key that has no connected bank yet', () =>
        Effect.gen(function* () {
            resetHarness();
            const connection = yield* EnableBankingConnectionService;

            expect(yield* connection.findSavedApplicationId()).toBe('app-validated');
        }).pipe(Effect.provide(makeConnectionLayer()))
    );

    it.effect('deletes the unconnected key it replaces', () =>
        Effect.gen(function* () {
            resetHarness();
            const connection = yield* EnableBankingConnectionService;

            yield* connection.saveKey('app-new', 'pem');

            expect(harness.removedKeys).toEqual(['app-validated']);
        }).pipe(Effect.provide(makeConnectionLayer()))
    );

    it.effect('closes the in-app browser on request', () =>
        Effect.gen(function* () {
            resetHarness();
            const connection = yield* EnableBankingConnectionService;

            yield* connection.begin('app-1', BANK, null).pipe(Effect.asVoid);
            const dismissCallsBeforeClose = harness.dismissCalls;
            yield* connection.closeBrowser;

            expect(harness.dismissCalls).toBe(dismissCallsBeforeClose + 1);
        }).pipe(Effect.provide(makeConnectionLayer()))
    );

    it.effect('keeps the pending authorization when a stale callback arrives', () =>
        Effect.gen(function* () {
            resetHarness({ isStateMismatch: true });
            const connection = yield* EnableBankingConnectionService;

            yield* connection.begin('app-1', BANK, null).pipe(Effect.asVoid);
            yield* Effect.flip(connection.finish('budgie://enable-banking/callback?code=old-code&state=old-state'));

            expect(harness.pending).toEqual(PENDING);
        }).pipe(Effect.provide(makeConnectionLayer()))
    );
});

describe('syncRequestSignerLayer', () => {
    const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
    const keyName = 'enable-banking.key.app-signer';
    const restoreSignerFixture = Effect.sync(() => {
        secrets.delete(keyName);
        resetHarness();
    });

    it.effect('signs with the stored key and deletes it', () =>
        Effect.gen(function* () {
            resetHarness();
            secrets.set(keyName, yield* parseEnableBankingPem(privateKey.export({ type: 'pkcs8', format: 'pem' })));
            const signer = yield* SyncRequestSigner;

            expect(yield* signer.sign('app-signer', 'header.payload')).toBe(
                createSign('RSA-SHA256').update('header.payload').sign(privateKey, 'base64url')
            );

            yield* signer.deleteKey('app-signer');

            expect(secrets.has(keyName)).toBe(false);
        }).pipe(Effect.ensuring(restoreSignerFixture), Effect.provide(syncRequestSignerLayer))
    );

    it.effect('reports a missing or unusable key as unauthorized', () =>
        Effect.gen(function* () {
            resetHarness();
            secrets.delete(keyName);
            const signer = yield* SyncRequestSigner;

            const missing = yield* Effect.flip(signer.sign('app-signer', 'header.payload'));
            secrets.set(keyName, 'not a key');
            const unusable = yield* Effect.flip(signer.sign('app-signer', 'header.payload'));

            expect(missing).toBeInstanceOf(SyncUnauthorizedError);
            expect(missing.message).toBe('signing-key-missing');
            expect(unusable).toBeInstanceOf(SyncUnauthorizedError);
            expect(unusable.message).toBe('signing-key-unusable');
        }).pipe(Effect.ensuring(restoreSignerFixture), Effect.provide(syncRequestSignerLayer))
    );

    it.effect('defers when secure storage is unavailable', () =>
        Effect.gen(function* () {
            resetHarness({ failSecureStore: true });
            const signer = yield* SyncRequestSigner;

            const error = yield* Effect.flip(signer.sign('app-signer', 'header.payload'));

            expect(error).toBeInstanceOf(SyncDeferredError);
            expect(error.message).toBe('secure-storage-unavailable');
        }).pipe(Effect.ensuring(restoreSignerFixture), Effect.provide(syncRequestSignerLayer))
    );
});
