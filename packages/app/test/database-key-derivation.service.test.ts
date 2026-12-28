import { beforeEach, vi } from 'bun:test';
import { pbkdf2Sync } from 'node:crypto';

import { Db, makeEffectSqliteClientDatabase } from '@budgie/contracts';
import { describe, expect, it } from '@effect/vitest';
import { hmac } from '@noble/hashes/hmac.js';
import { sha512 } from '@noble/hashes/sha2.js';
import { utf8ToBytes } from '@noble/hashes/utils.js';
import { withReplicas } from 'drizzle-orm/sqlite-core/effect';
import * as Clock from 'effect/Clock';
import * as Duration from 'effect/Duration';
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

import { failures, resetSecureStore, secrets } from './fixture/expo-secure-store-fake';
import { inertSqlClient, makeInertSqlClient } from './fixture/inert-sql-client';
import { deriveRawKeyWithNode, RAW_KEY_ENTRY } from './fixture/raw-database-key';

vi.mock('expo-secure-store', () => import('./fixture/expo-secure-store-fake'));
vi.mock('expo-file-system', () => import('./fixture/expo-file-system-fake'));
vi.mock('@effect/sql-sqlite-react-native/SqliteClient', async () => ({ withAsyncQuery: (await import('effect/Function')).identity }));
vi.mock('../src/@generic/drizzle/utils/open-sqlite-client.util', async () => {
    const Effect = await import('effect/Effect');
    const { inertSqlClient } = await import('./fixture/inert-sql-client');
    const { DatabaseOpenError } = await import('../src/@generic/drizzle/error/database-open.error');

    return {
        openSqliteClient: vi.fn(
            (_filename: string, databaseKey: string | null) =>
                nextOpens.shift() ??
                (databaseKey === database.rawKey ? inertSqlClient : Effect.fail(DatabaseOpenError.make({ cause: 'wrong key' })))
        )
    };
});

const database = vi.hoisted<{ salt: string | null; rawKey: string }>(() => ({ salt: null, rawKey: '' }));
const nextOpens = vi.hoisted<Effect.Effect<unknown, unknown, Reactivity.Reactivity>[]>(() => []);

const pin = '1234';
const saltBytes = Uint8Array.from({ length: 16 }, (_, index) => index * 7);
const salt = Buffer.from(saltBytes).toString('hex');
const key = deriveRawKeyWithNode(pin, saltBytes);
const toHex = (bytes: Uint8Array) => Buffer.from(bytes).toString('hex');
const readRecord = (): unknown => JSON.parse(secrets.get(RAW_KEY_ENTRY) ?? 'null');
const buildProgress = (completedRounds: number) => {
    const keyedPin = hmac.create(sha512, utf8ToBytes(pin));
    const { chain, accumulator } = advancePbkdf2(keyedPin, startPbkdf2(keyedPin, saltBytes), completedRounds - 1);

    return { salt, completedRounds, chain: toHex(chain), accumulator: toHex(accumulator) };
};
const finishedKey = JSON.stringify({ salt, key });
const nearlyDone = JSON.stringify(buildProgress(255_936));
const progressOfAnotherFile = JSON.stringify({ ...buildProgress(64_000), salt: 'ab'.repeat(16) });
const makeCountingClock = (millisPerRead: number, pauses: number[], jumpInFirstStep = 0): Clock.Clock => {
    let now = 0;
    let reads = 0;
    const readMillis = () => {
        reads += 1;
        now += millisPerRead + (reads === 2 ? jumpInFirstStep : 0);

        return now;
    };
    const readNanos = () => BigInt(now) * 1_000_000n;

    return {
        currentTimeMillisUnsafe: readMillis,
        currentTimeMillis: Effect.sync(readMillis),
        currentTimeNanosUnsafe: readNanos,
        currentTimeNanos: Effect.sync(readNanos),
        monotonicTimeNanosUnsafe: readNanos,
        monotonicTimeNanos: Effect.sync(readNanos),
        sleep: duration => Effect.sync(() => void pauses.push(Duration.toMillis(duration)))
    };
};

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
const passSteps = (times: number) => Effect.repeat(TestClock.adjust('16 millis'), { times });
const deriveSteps = (times: number) => Effect.tap(Effect.forkChild(derive), () => passSteps(times));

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
        resetSecureStore();
        secrets.set('user_pin', pin);
        database.salt = salt;
        database.rawKey = `x'${key}${salt}'`;
        nextOpens.length = 0;
        vi.mocked(openSqliteClient).mockClear();
    });

    it.effect('finishes from the last checkpoint and stores the key that opens the database', () =>
        Effect.gen(function* () {
            secrets.set(RAW_KEY_ENTRY, nearlyDone);

            yield* Fiber.join(yield* deriveSteps(20));

            expect(openSqliteClient).toHaveBeenCalledTimes(1);
            expect(readRecord()).toEqual({ salt, key });
        }).pipe(Effect.provide(testLayer))
    );

    it.effect('stores no key when it does not open the database and does not derive it again', () =>
        Effect.gen(function* () {
            secrets.set(RAW_KEY_ENTRY, nearlyDone);
            database.rawKey = 'another key';

            yield* Fiber.join(yield* deriveSteps(20));
            yield* derive;

            expect(openSqliteClient).toHaveBeenCalledTimes(1);
            expect(readRecord()).toEqual({ salt, key: null });
        }).pipe(Effect.provide(testLayer))
    );

    it.effect('leaves the key turned off when the app dies while the key is checked', () =>
        Effect.gen(function* () {
            const recordsWhileChecking: unknown[] = [];
            secrets.set(RAW_KEY_ENTRY, nearlyDone);
            nextOpens.push(
                Effect.sync(() => void recordsWhileChecking.push(readRecord())).pipe(Effect.andThen(Effect.die('native crash')))
            );

            yield* Fiber.await(yield* deriveSteps(20));

            expect(recordsWhileChecking).toEqual([{ salt, key: null }]);
            expect(readRecord()).toEqual({ salt, key: null });
        }).pipe(Effect.provide(testLayer))
    );

    it.effect('makes a PIN change wait until the key check has ended', () =>
        Effect.gen(function* () {
            const workload = yield* Workload;
            const events: string[] = [];
            secrets.set(RAW_KEY_ENTRY, nearlyDone);
            nextOpens.push(
                Effect.sleep('1 minute').pipe(Effect.andThen(inertSqlClient), Effect.tap(Effect.sync(() => void events.push('checked'))))
            );

            const deriving = yield* deriveSteps(20);
            const changePin = Effect.andThen(workload.block, workload.awaitForegroundIdle);
            const blocking = yield* Effect.forkChild(
                Effect.andThen(
                    changePin,
                    Effect.sync(() => void events.push('changed'))
                )
            );
            yield* TestClock.adjust('2 minutes');
            yield* Fiber.join(blocking);

            expect(events).toEqual(['checked', 'changed']);
            expect(readRecord()).toEqual({ salt, key });
            yield* Fiber.interrupt(deriving);
        }).pipe(Effect.provide(testLayer))
    );

    it.effect.each([
        { device: 'fast', millisPerClockRead: 0, expectedPauses: Array.from({ length: 2 }, () => 16) },
        { device: 'slow', millisPerClockRead: 10, expectedPauses: [80, 80, 80, 80, 80, 80, 80, 40, 80, 80, 80, 80, 80, 80, 80, 40] }
    ])('rests at least four times as long as it works on a $device device', ({ millisPerClockRead, expectedPauses }) =>
        Effect.gen(function* () {
            secrets.set(RAW_KEY_ENTRY, nearlyDone);
            const pauses: number[] = [];
            const clock = makeCountingClock(millisPerClockRead, pauses);

            yield* derive.pipe(Effect.provideService(Clock.Clock, clock));

            expect(pauses).toEqual(expectedPauses);
            expect(readRecord()).toEqual({ salt, key });
        }).pipe(Effect.provide(testLayer))
    );

    it.effect.each([
        { change: 'jumps ahead 8 hours while the app is suspended', jump: 28_800_000, expectedPauses: [1_000, 16, 16] },
        { change: 'is set back 8 hours', jump: -28_800_000, expectedPauses: [16, 16] }
    ])('never rests longer than a second when the clock $change inside a step', ({ jump, expectedPauses }) =>
        Effect.gen(function* () {
            secrets.set(RAW_KEY_ENTRY, nearlyDone);
            const pauses: number[] = [];

            yield* derive.pipe(Effect.provideService(Clock.Clock, makeCountingClock(0, pauses, jump)));

            expect(pauses).toEqual(expectedPauses);
            expect(readRecord()).toEqual({ salt, key });
        }).pipe(Effect.provide(testLayer))
    );

    it.effect('leaves the stored key alone when the keychain cannot be read', () =>
        Effect.gen(function* () {
            secrets.set(RAW_KEY_ENTRY, finishedKey);
            failures.get = RAW_KEY_ENTRY;

            yield* Fiber.await(yield* deriveSteps(80));

            expect(readRecord()).toEqual({ salt, key });
        }).pipe(Effect.provide(testLayer))
    );

    it.effect('resumes from its last checkpoint after the app was closed', () =>
        Effect.gen(function* () {
            yield* Fiber.interrupt(yield* deriveSteps(80));
            expect(readRecord()).toEqual(buildProgress(2_048));

            yield* passSteps(80);
            expect(readRecord()).toEqual(buildProgress(2_048));

            yield* Fiber.interrupt(yield* deriveSteps(80));
            expect(readRecord()).toEqual(buildProgress(4_096));
        }).pipe(Effect.provide(testLayer))
    );

    it.effect.each([
        ['belongs to another file', progressOfAnotherFile],
        ['cannot be parsed', '{"salt":"']
    ])('starts over when the checkpoint %s', ([, checkpoint]) =>
        Effect.gen(function* () {
            secrets.set(RAW_KEY_ENTRY, checkpoint);

            yield* Fiber.interrupt(yield* deriveSteps(80));

            expect(readRecord()).toEqual(buildProgress(2_048));
        }).pipe(Effect.provide(testLayer))
    );

    it.effect('stands still while the lane is blocked or foreground work runs', () =>
        Effect.gen(function* () {
            const workload = yield* Workload;
            const foregroundWork = yield* Effect.forkChild(workload.runForeground(Effect.sleep('1 minute')));
            const fiber = yield* deriveSteps(80);
            expect(secrets.has(RAW_KEY_ENTRY)).toBe(false);

            yield* workload.block;
            yield* TestClock.adjust('1 minute');
            yield* Fiber.join(foregroundWork);
            yield* passSteps(80);
            expect(secrets.has(RAW_KEY_ENTRY)).toBe(false);

            yield* workload.unblock;
            yield* workload.run(Effect.void);
            yield* passSteps(80);
            expect(readRecord()).toEqual(buildProgress(2_048));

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

            expect(secrets.has(RAW_KEY_ENTRY)).toBe(false);
        }).pipe(Effect.provide(testLayer))
    );
});
