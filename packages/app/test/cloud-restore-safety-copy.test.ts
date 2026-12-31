import { beforeEach, vi } from 'bun:test';

import { CloudSyncSafetyCopy } from '@budgie/cloud-sync';
import { P2pTransferTitleResolver } from '@budgie/consolidation';
import { LedgerWorkload, TransferConsolidationBankFlow } from '@budgie/ledger';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Exit from 'effect/Exit';
import * as FetchHttpClient from 'effect/http/FetchHttpClient';
import * as Layer from 'effect/Layer';
import * as Reactivity from 'effect/reactivity/Reactivity';
import * as TestClock from 'effect/testing/TestClock';

import { DatabaseRekeyService } from '../src/@generic/drizzle/service/database-rekey.service';
import { RESTORE_SAFETY_COPY_LIFETIME_MILLISECONDS } from '../src/cloud-backup/constant/restore-safety-copy-lifetime.constant';
import { RESTORE_SAFETY_FILES, SWITCH_SAFETY_FILE } from '../src/cloud-backup/constant/restore-safety-files.constant';
import { recoverInterruptedRestore } from '../src/cloud-backup/utils/recover-interrupted-restore.util';
import { writeRestoreSafetyCopy } from '../src/cloud-backup/utils/write-restore-safety-copy.util';
import { cloudSyncSafetyCopyLayer } from '../src/cloud-sync/layer/cloud-sync-safety-copy.layer';

import { resetStorage, storage } from './fixture/expo-file-system-fake';
import { inertDbLayer } from './fixture/inert-db-layer';

vi.mock('../src/@generic/drizzle/service/database-rekey.service', async () => {
    const Context = await import('effect/Context');
    const Layer = await import('effect/Layer');
    const Effect = await import('effect/Effect');
    const serviceName = 'test/SafetyRekey';

    return {
        DatabaseRekeyService: Object.assign(Context.Service<object>(serviceName), {
            layer: Layer.succeed(Context.Service<object>(serviceName), { exportEncryptedCopy: () => Effect.die('export failed') })
        })
    };
});
vi.mock('../src/@generic/drizzle/utils/read-database-key.util', async () => {
    const Effect = await import('effect/Effect');

    return { readDatabaseKey: Effect.succeed(null) };
});

vi.mock('@lingui/core/macro', () => ({ msg: (message: unknown) => message, t: (parts: TemplateStringsArray) => parts.join('') }));

vi.mock('expo-file-system', () => import('./fixture/expo-file-system-fake'));

const safetyCopyDependencies = Layer.mergeAll(
    inertDbLayer,
    FetchHttpClient.layer,
    Reactivity.layer,
    Layer.mock(LedgerWorkload)({}),
    Layer.mock(TransferConsolidationBankFlow)({}),
    Layer.succeed(P2pTransferTitleResolver, () => 'unused')
);
const safetyCopyLayer = cloudSyncSafetyCopyLayer.pipe(Layer.provideMerge(safetyCopyDependencies));
const safetyPath = `documents/SQLite/${RESTORE_SAFETY_FILES.copy}`;

describe('restore safety copy expiry', () => {
    beforeEach(resetStorage);
    it.effect('keeps the previous safety copy when sync export fails', () =>
        Effect.gen(function* () {
            storage.files.set(safetyPath, 'previous-copy');
            storage.modified.set(safetyPath, 123);
            const safety = yield* CloudSyncSafetyCopy;
            expect(Exit.isFailure(yield* Effect.exit(safety.create))).toBe(true);
            expect(storage.files.get(safetyPath)).toBe('previous-copy');
            expect(storage.modified.get(safetyPath)).toBe(123);
        }).pipe(Effect.provide(safetyCopyLayer))
    );
    it.effect('keeps the previous safety copy when exporting fails', () =>
        Effect.gen(function* () {
            storage.files.set(safetyPath, 'previous-copy');
            storage.modified.set(safetyPath, 123);
            expect(
                Exit.isFailure(
                    yield* Effect.exit(
                        writeRestoreSafetyCopy(null).pipe(
                            Effect.provide(Layer.mock(DatabaseRekeyService)({ exportEncryptedCopy: () => Effect.die('export failed') }))
                        )
                    )
                )
            ).toBe(true);
            expect(storage.files.get(safetyPath)).toBe('previous-copy');
            expect(storage.modified.get(safetyPath)).toBe(123);
        }).pipe(Effect.provide(inertDbLayer))
    );
    it.effect('writes the copy of the switch beside the copy of a restore', () =>
        Effect.gen(function* () {
            storage.files.set(safetyPath, 'previous-copy');
            yield* writeRestoreSafetyCopy(null, SWITCH_SAFETY_FILE).pipe(
                Effect.provide(
                    Layer.mock(DatabaseRekeyService)({
                        exportEncryptedCopy: () =>
                            Effect.sync(() => void storage.files.set(`documents/SQLite/${RESTORE_SAFETY_FILES.partial}`, 'switch-copy'))
                    })
                )
            );
            expect(storage.files.get(safetyPath)).toBe('previous-copy');
            expect(storage.files.get(`documents/SQLite/${SWITCH_SAFETY_FILE}`)).toBe('switch-copy');
        }).pipe(Effect.provide(inertDbLayer))
    );
    it.effect('does not take the copy of an earlier attempt for the copy of the switch', () =>
        Effect.gen(function* () {
            const safety = yield* CloudSyncSafetyCopy;

            storage.files.set(`documents/SQLite/${SWITCH_SAFETY_FILE}`, 'first-attempt');
            expect(Exit.isFailure(yield* Effect.exit(safety.createForSwitch))).toBe(true);
            expect(storage.files.get(`documents/SQLite/${SWITCH_SAFETY_FILE}`)).toBe('first-attempt');
        }).pipe(Effect.provide(safetyCopyLayer))
    );
    it.effect.each(['copy', 'move'])('retries interrupted recovery after a failed %s', failure =>
        Effect.gen(function* () {
            storage.files.set(safetyPath, 'original');
            storage.files.set('documents/SQLite/pre-restore.pending', '');
            storage.failCopy = failure === 'copy';
            storage.failMoveFrom = failure === 'move' ? 'documents/SQLite/pre-restore.db.recovering' : null;
            const error = yield* Effect.flip(recoverInterruptedRestore);
            expect(error._tag).toBe('DatabaseOpenError');
            expect(storage.files.has('documents/SQLite/pre-restore.pending')).toBe(true);
            expect(storage.files.has('documents/SQLite/budgie.db')).toBe(false);
            storage.failCopy = false;
            storage.failMoveFrom = null;
            yield* recoverInterruptedRestore;
            expect(storage.files.get('documents/SQLite/budgie.db')).toBe('original');
            expect(storage.files.has('documents/SQLite/pre-restore.pending')).toBe(false);
            expect(storage.files.get(safetyPath)).toBe('original');
        })
    );
    it.effect('keeps the shared safety copy for seven days and removes it only after expiry', () =>
        Effect.gen(function* () {
            storage.files.set(safetyPath, 'copy');
            storage.modified.set(safetyPath, 0);
            yield* TestClock.setTime(RESTORE_SAFETY_COPY_LIFETIME_MILLISECONDS);
            yield* recoverInterruptedRestore;
            expect(storage.files.has(safetyPath)).toBe(true);
            yield* TestClock.adjust(1);
            yield* recoverInterruptedRestore;
            expect(storage.files.has(safetyPath)).toBe(false);
        })
    );
});
