import { beforeEach, vi } from 'bun:test';
import { pbkdf2Sync } from 'node:crypto';

import { Db, makeEffectSqliteClientDatabase } from '@budgie/contracts';
import { describe, expect, it } from '@effect/vitest';
import { hmac } from '@noble/hashes/hmac.js';
import { sha512 } from '@noble/hashes/sha2.js';
import { utf8ToBytes } from '@noble/hashes/utils.js';
import { withReplicas } from 'drizzle-orm/sqlite-core/effect';
import * as Effect from 'effect/Effect';
import * as Fiber from 'effect/Fiber';
import { identity } from 'effect/Function';
import * as FetchHttpClient from 'effect/http/FetchHttpClient';
import * as Layer from 'effect/Layer';
import * as Reactivity from 'effect/reactivity/Reactivity';
import * as TestClock from 'effect/testing/TestClock';

import { DatabaseKeyDerivationService } from '../src/@generic/drizzle/service/database-key-derivation.service';
import { advancePbkdf2 } from '../src/@generic/drizzle/utils/advance-pbkdf2.util';
import { openSqliteClient } from '../src/@generic/drizzle/utils/open-sqlite-client.util';
import { startPbkdf2 } from '../src/@generic/drizzle/utils/start-pbkdf2.util';
import { Workload } from '../src/@generic/service/workload.service';

import { secrets } from './fixture/expo-secure-store-fake';
import { makeInertSqlClient } from './fixture/inert-sql-client';
import { deriveRawKeyWithNode } from './fixture/raw-database-key';

import type * as Duration from 'effect/Duration';

vi.mock('expo-secure-store', () => import('./fixture/expo-secure-store-fake'));
vi.mock('expo-file-system', () => import('./fixture/expo-file-system-fake'));
vi.mock('@effect/sql-sqlite-react-native/SqliteClient', async () => ({ withAsyncQuery: (await import('effect/Function')).identity }));
vi.mock('../src/@generic/drizzle/utils/open-sqlite-client.util', async () => {
    const Effect = await import('effect/Effect');
    const { inertSqlClient } = await import('./fixture/inert-sql-client');
    const { DatabaseOpenError } = await import('../src/@generic/drizzle/error/database-open.error');

    return {
        openSqliteClient: vi.fn((_filename: string, databaseKey: string | null) =>
            databaseKey === database.rawKey ? inertSqlClient : Effect.fail(DatabaseOpenError.make({ cause: 'wrong key' }))
        )
    };
});

const database = vi.hoisted<{ salt: string | null; rawKey: string }>(() => ({ salt: null, rawKey: '' }));

const pin = '1234';
const saltBytes = Uint8Array.from({ length: 16 }, (_, index) => index * 7);
const salt = Buffer.from(saltBytes).toString('hex');
const key = deriveRawKeyWithNode(pin, saltBytes);
const toHex = (bytes: Uint8Array) => Buffer.from(bytes).toString('hex');
const readRecord = (): unknown => JSON.parse(secrets.get('database_raw_key') ?? 'null');
const buildProgress = (completedRounds: number) => {
    const keyedPin = hmac.create(sha512, utf8ToBytes(pin));
    const { chain, accumulator } = advancePbkdf2(keyedPin, startPbkdf2(keyedPin, saltBytes), completedRounds - 1);

    return { salt, completedRounds, chain: toHex(chain), accumulator: toHex(accumulator) };
};
const nearlyDone = JSON.stringify(buildProgress(255_936));
const progressOfAnotherFile = JSON.stringify({ ...buildProgress(64_000), salt: 'ab'.repeat(16) });

const databaseLayer = Layer.effect(
    Db,
    Effect.gen(function* () {
        const client = yield* makeInertSqlClient(sql =>
            sql === 'PRAGMA cipher_salt' && database.salt !== null ? [{ cipher_salt: database.salt }] : []
        );
        const inertDatabase = yield* makeEffectSqliteClientDatabase(client, { runQuery: identity });

        return withReplicas(inertDatabase, [inertDatabase]);
    })
);
const testLayer = DatabaseKeyDerivationService.layer.pipe(
    Layer.provideMerge(Workload.layer),
    Layer.provideMerge(Layer.mergeAll(databaseLayer, FetchHttpClient.layer)),
    Layer.provideMerge(Reactivity.layer)
);
const derive = Effect.flatMap(DatabaseKeyDerivationService, service => service.derive());
const deriveFor = (duration: Duration.Input) =>
    Effect.gen(function* () {
        const fiber = yield* Effect.forkChild(derive);
        yield* TestClock.adjust(duration);

        return fiber;
    });

describe('PBKDF2 in steps', () => {
    it.effect.each([
        { password: '1234', steps: [1, 31, 32, 936] },
        { password: 'пін-код', steps: [999] },
        { password: 'a passphrase longer than one SHA-512 block '.repeat(5), steps: [500, 500] }
    ])('matches node:crypto for $password', ({ password, steps }) =>
        Effect.sync(() => {
            const keyedHash = hmac.create(sha512, utf8ToBytes(password));
            const state = steps.reduce((current, rounds) => advancePbkdf2(keyedHash, current, rounds), startPbkdf2(keyedHash, saltBytes));

            expect(toHex(state.accumulator)).toBe(pbkdf2Sync(password, saltBytes, state.completedRounds, 32, 'sha512').toString('hex'));
        })
    );
});

describe('DatabaseKeyDerivationService.derive', () => {
    beforeEach(() => {
        secrets.clear();
        secrets.set('user_pin', pin);
        database.salt = salt;
        database.rawKey = `x'${key}${salt}'`;
        vi.mocked(openSqliteClient).mockClear();
    });

    it.effect('finishes from the last checkpoint and stores the key that opens the database', () =>
        Effect.gen(function* () {
            secrets.set('database_raw_key', nearlyDone);

            yield* Fiber.join(yield* deriveFor('1 second'));

            expect(openSqliteClient).toHaveBeenCalledTimes(1);
            expect(readRecord()).toEqual({ salt, key });
        }).pipe(Effect.provide(testLayer))
    );

    it.effect('stores no key when it does not open the database and does not derive it again', () =>
        Effect.gen(function* () {
            secrets.set('database_raw_key', nearlyDone);
            database.rawKey = 'another key';

            yield* Fiber.join(yield* deriveFor('1 second'));
            yield* derive;

            expect(openSqliteClient).toHaveBeenCalledTimes(1);
            expect(readRecord()).toEqual({ salt, key: null });
        }).pipe(Effect.provide(testLayer))
    );

    it.effect('resumes from its last checkpoint after the app was closed', () =>
        Effect.gen(function* () {
            yield* Fiber.interrupt(yield* deriveFor('5 seconds'));
            expect(readRecord()).toEqual(buildProgress(8_000));

            yield* TestClock.adjust('1 minute');
            expect(readRecord()).toEqual(buildProgress(8_000));

            yield* Fiber.interrupt(yield* deriveFor('5 seconds'));
            expect(readRecord()).toEqual(buildProgress(16_000));
        }).pipe(Effect.provide(testLayer))
    );

    it.effect('starts over when the checkpoint belongs to another file', () =>
        Effect.gen(function* () {
            secrets.set('database_raw_key', progressOfAnotherFile);

            yield* Fiber.interrupt(yield* deriveFor('5 seconds'));

            expect(readRecord()).toEqual(buildProgress(8_000));
        }).pipe(Effect.provide(testLayer))
    );

    it.effect('stands still while the lane is blocked or foreground work runs', () =>
        Effect.gen(function* () {
            const workload = yield* Workload;
            const foregroundWork = yield* Effect.forkChild(workload.runForeground(Effect.sleep('1 minute')));
            const fiber = yield* deriveFor('30 seconds');
            expect(secrets.has('database_raw_key')).toBe(false);

            yield* TestClock.adjust('30 seconds');
            yield* Fiber.join(foregroundWork);
            yield* workload.block;
            yield* TestClock.adjust('1 minute');
            expect(secrets.has('database_raw_key')).toBe(false);

            yield* workload.unblock;
            yield* workload.run(Effect.void);
            yield* TestClock.adjust('5 seconds');
            expect(readRecord()).toEqual(buildProgress(8_000));

            yield* Fiber.interrupt(fiber);
        }).pipe(Effect.provide(testLayer))
    );

    it.effect.each(['no PIN is stored', 'the database is not encrypted'])('does nothing when %s', reason =>
        Effect.gen(function* () {
            if (reason === 'no PIN is stored') {
                secrets.delete('user_pin');
            } else {
                database.salt = null;
            }

            yield* derive;

            expect(secrets.has('database_raw_key')).toBe(false);
        }).pipe(Effect.provide(testLayer))
    );
});
