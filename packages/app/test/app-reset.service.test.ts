import { vi } from 'bun:test';

import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Semaphore from 'effect/Semaphore';

import { DatabaseLifecycleService } from '../src/@generic/drizzle/service/database-lifecycle.service';
import { AppResetService } from '../src/@generic/service/app-reset.service';
import { AiModelResidencyService } from '../src/ai/service/ai-model-residency.service';
import { AiStorageReplacementService } from '../src/ai/service/ai-storage-replacement.service';
import { AuthService } from '../src/auth/service/auth.service';
import { cloudSyncStateStoreLayer } from '../src/cloud-sync/layer/cloud-sync-state-store.layer';
import { SiriCatalogService } from '../src/siri/service/siri-catalog.service';
import { EnableBankingSecureStore } from '../src/sync/service/enable-banking-secure-store.service';
import { PatternCacheService } from '../src/transaction/service/pattern-cache/pattern-cache.service';

import { resetStorage, storage } from './fixture/expo-file-system-fake';
import { inertDbLayer } from './fixture/inert-db-layer';

vi.mock('../src/@generic/drizzle/service/database-lifecycle.service', async () => {
    const Context = await import('effect/Context');

    return { DatabaseLifecycleService: Context.Service<object>('test/ResetLifecycle') };
});
vi.mock('../src/ai/service/ai-storage-replacement.service', async () => {
    const Context = await import('effect/Context');

    return { AiStorageReplacementService: Context.Service<object>('test/ResetStorage') };
});
vi.mock('../src/ai/service/ai-model-residency.service', async () => {
    const Context = await import('effect/Context');

    return { AiModelResidencyService: Context.Service<object>('test/ResetResidency') };
});
vi.mock('../src/auth/service/auth.service', async () => {
    const Context = await import('effect/Context');

    return { AuthService: Context.Service<object>('test/ResetAuth') };
});
vi.mock('../src/transaction/service/pattern-cache/pattern-cache.service', async () => {
    const Context = await import('effect/Context');

    return { PatternCacheService: Context.Service<object>('test/ResetPatternCache') };
});
vi.mock('../src/siri/service/siri-catalog.service', async () => {
    const Context = await import('effect/Context');

    return { SiriCatalogService: Context.Service<object>('test/ResetSiri') };
});
vi.mock('../src/sync/service/enable-banking-secure-store.service', async () => {
    const Context = await import('effect/Context');

    return { EnableBankingSecureStore: Context.Service<object>('test/ResetEnableBanking') };
});
vi.mock('@lingui/core/macro', () => ({ msg: (message: unknown) => message, t: (parts: TemplateStringsArray) => parts.join('') }));
vi.mock('../src/@generic/utils/reload-app.util', () => import('./fixture/reload-app-fake'));
vi.mock('expo-file-system', () => import('./fixture/expo-file-system-fake'));

const pinHolder: { pin: string | null } = { pin: 'previous-pin' };

const resetLayer = Layer.effect(AppResetService, AppResetService.make).pipe(
    Layer.provide([
        Layer.mock(DatabaseLifecycleService)({ run: (_operation, effect) => effect, close: () => Effect.void }),
        Layer.mock(AiStorageReplacementService)({ pauseLongLivedRuntime: () => Effect.void }),
        Layer.mock(AiModelResidencyService)({ drainLock: Semaphore.makeUnsafe(1), suspend: () => Effect.void }),
        Layer.mock(AuthService)({
            persistPin: pin =>
                Effect.sync(() => {
                    pinHolder.pin = pin;
                })
        }),
        Layer.mock(PatternCacheService)({ invalidate: () => undefined }),
        Layer.mock(SiriCatalogService)({ clear: () => Effect.void }),
        Layer.mock(EnableBankingSecureStore)({ forgetLastKey: () => Effect.void }),
        cloudSyncStateStoreLayer
    ])
);

describe('app reset', () => {
    it.effect('erases the live database and every moved-aside database', () =>
        Effect.gen(function* () {
            resetStorage();
            storage.files.set('documents/SQLite/budgie.db', 'live');
            storage.files.set('documents/SQLite/budgie.db-wal', 'live-wal');
            storage.files.set('documents/SQLite/budgie.db-journal', 'live-journal');
            storage.files.set('documents/SQLite/budgie.db.bak-journal', 'backup-journal');
            storage.files.set('documents/SQLite/budgie.db.replaced-123', 'original');
            storage.files.set('documents/SQLite/budgie.db.replaced-123-wal', 'original-wal');
            storage.files.set('documents/SQLite/budgie.db.bak', 'rekey-backup');
            storage.files.set('documents/SQLite/pre-switch.db', 'switch-copy');
            storage.files.set('documents/cloud-sync-state.json', '{"boundUserRecordName":"owner"}');
            storage.files.set('documents/cloud-sync-state.json.tmp', '{"boundUserRecordName":"owner"}');

            yield* Effect.flatMap(AppResetService, service => service.clearAllDataAndRestart()).pipe(
                Effect.provide([resetLayer, inertDbLayer])
            );

            expect([...storage.files.keys()].filter(path => path.startsWith('documents/SQLite/budgie.db'))).toEqual([]);
            expect(storage.files.has('documents/SQLite/pre-switch.db')).toBe(false);
            expect(storage.files.has('documents/cloud-sync-state.json')).toBe(false);
            expect(storage.files.has('documents/cloud-sync-state.json.tmp')).toBe(false);
        })
    );
    it.effect('keeps the live database and its PIN while an older copy it would be restored from cannot be erased', () =>
        Effect.gen(function* () {
            resetStorage();
            pinHolder.pin = 'previous-pin';
            storage.files.set('documents/SQLite/budgie.db', 'live');
            storage.files.set('documents/SQLite/budgie.db.bak', 'rekey-backup');
            storage.files.set('documents/cloud-sync-state.json', '{"boundUserRecordName":"owner"}');
            storage.failDelete = 'documents/SQLite/budgie.db.bak';

            yield* Effect.exit(
                Effect.flatMap(AppResetService, service => service.clearAllDataAndRestart()).pipe(
                    Effect.provide([resetLayer, inertDbLayer])
                )
            );

            expect(storage.files.get('documents/SQLite/budgie.db')).toBe('live');
            expect(storage.files.get('documents/cloud-sync-state.json')).toBe('{"boundUserRecordName":"owner"}');
            expect(pinHolder.pin).toBe('previous-pin');
        })
    );
});
