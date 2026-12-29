import { beforeEach, vi } from 'bun:test';
import { pbkdf2Sync } from 'node:crypto';

import { Db, makeEffectSqliteClientDatabase } from '@budgie/contracts';
import { TransferConsolidationDrainerService } from '@budgie/sync';
import { describe, expect, it } from '@effect/vitest';
import { hmac } from '@noble/hashes/hmac.js';
import { sha512 } from '@noble/hashes/sha2.js';
import { utf8ToBytes } from '@noble/hashes/utils.js';
import { withReplicas } from 'drizzle-orm/sqlite-core/effect';
import * as Clock from 'effect/Clock';
import * as Duration from 'effect/Duration';
import * as Effect from 'effect/Effect';
import * as Exit from 'effect/Exit';
import * as Fiber from 'effect/Fiber';
import { identity } from 'effect/Function';
import * as FetchHttpClient from 'effect/http/FetchHttpClient';
import * as Layer from 'effect/Layer';
import * as Reactivity from 'effect/reactivity/Reactivity';
import * as Scope from 'effect/Scope';
import * as TestClock from 'effect/testing/TestClock';

import { emptyFn } from '@rnw-community/shared';

import { DatabaseLifecycleOperationEnum } from '../src/@generic/drizzle/enum/database-lifecycle-operation.enum';
import { DatabaseConnectionService } from '../src/@generic/drizzle/service/database-connection.service';
import { DatabaseKeyDerivationService } from '../src/@generic/drizzle/service/database-key-derivation.service';
import { DatabaseLifecycleService } from '../src/@generic/drizzle/service/database-lifecycle.service';
import { DatabaseRekeyService } from '../src/@generic/drizzle/service/database-rekey.service';
import { advancePbkdf2 } from '../src/@generic/drizzle/utils/advance-pbkdf2.util';
import { openSqliteClient } from '../src/@generic/drizzle/utils/open-sqlite-client.util';
import { persistDatabaseKey } from '../src/@generic/drizzle/utils/persist-database-key.util';
import { startPbkdf2 } from '../src/@generic/drizzle/utils/start-pbkdf2.util';
import { Workload } from '../src/@generic/service/workload.service';
import { AuthService } from '../src/auth/service/auth.service';
import { PinAttemptService } from '../src/auth/service/pin-attempt.service';
import { HistoricalMarketDataDrainerService } from '../src/market-data/service/historical-market-data-drainer.service';
import { RuleApplicationDrainerService } from '../src/rule/service/rule-application-drainer.service';
import { WidgetSnapshotService } from '../src/widget/service/widget-snapshot.service';

import { failures, resetSecureStore, secrets } from './fixture/expo-secure-store-fake';
import { inertSqlClient, makeInertSqlClient } from './fixture/inert-sql-client';
import { deriveRawKeyWithNode, RAW_KEY_ENTRY } from './fixture/raw-database-key';

vi.mock('@lingui/core/macro', () => ({ msg: (message: unknown) => message, t: (parts: TemplateStringsArray) => parts.join('') }));
vi.mock('expo-secure-store', async () => {
    const fake = await import('./fixture/expo-secure-store-fake');

    return {
        ...fake,
        getItemAsync: (...parameters: Parameters<typeof fake.getItemAsync>) => {
            const heldRead = nextReads.shift();
            const value = fake.getItemAsync(...parameters);

            return heldRead === undefined ? value : heldRead.then(() => value);
        },
        setItemAsync: (...parameters: Parameters<typeof fake.setItemAsync>) =>
            (nextWrites.shift() ?? Promise.resolve()).then(() => fake.setItemAsync(...parameters)),
        deleteItemAsync: (...parameters: Parameters<typeof fake.deleteItemAsync>) =>
            (nextWrites.shift() ?? Promise.resolve()).then(() => fake.deleteItemAsync(...parameters))
    };
});
vi.mock('expo-file-system', () => import('./fixture/expo-file-system-fake'));
vi.mock('expo-local-authentication', () => ({ AuthenticationType: {} }));
vi.mock('react-native', () => ({ Platform: { OS: 'ios' } }));
vi.mock('../src/@generic/utils/reload-app.util', () => import('./fixture/reload-app-fake'));
vi.mock('../src/@generic/drizzle/service/database-rekey.service', async () => ({
    DatabaseRekeyService: (await import('./fixture/mock-modules')).tagModule('DerivationRekey')
}));
vi.mock('../src/widget/service/widget-snapshot.service', async () => ({
    WidgetSnapshotService: (await import('./fixture/mock-modules')).tagModule('DerivationWidget')
}));
vi.mock('@effect/sql-sqlite-react-native/SqliteClient', async () => ({ withAsyncQuery: (await import('effect/Function')).identity }));
vi.mock('../src/@generic/drizzle/service/database-connection.service', async () => ({
    DatabaseConnectionService: (await import('./fixture/mock-modules')).tagModule('DerivationConnection')
}));
vi.mock('../src/rule/service/rule-application-drainer.service', async () => ({
    RuleApplicationDrainerService: (await import('./fixture/mock-modules')).tagModule('DerivationRuleDrainer')
}));
vi.mock('../src/market-data/service/historical-market-data-drainer.service', async () => ({
    HistoricalMarketDataDrainerService: (await import('./fixture/mock-modules')).tagModule('DerivationMarketDrainer')
}));
vi.mock('../src/sync/layer/transfer-consolidation-drainer.layer', async () => ({
    transferConsolidationDrainerLayer: (await import('effect/Layer')).empty
}));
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
const nextOpens = vi.hoisted<Effect.Effect<unknown, unknown, Reactivity.Reactivity | Scope.Scope>[]>(() => []);
const nextWrites = vi.hoisted<Promise<void>[]>(() => []);
const nextReads = vi.hoisted<Promise<void>[]>(() => []);
const events: string[] = [];
const record = (event: string) => Effect.sync(() => void events.push(event));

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
const turnedOffKey = JSON.stringify({ salt, key: null });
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
const lifecycleLayer = Layer.effect(DatabaseLifecycleService, DatabaseLifecycleService.make).pipe(
    Layer.provide([
        Layer.unwrap(Effect.map(Db, db => Layer.mock(DatabaseConnectionService)({ db, close: record('database closed') }))),
        Layer.mock(TransferConsolidationDrainerService)({ cancelPending: () => Effect.void }),
        Layer.mock(RuleApplicationDrainerService)({ cancelPending: () => Effect.void }),
        Layer.mock(HistoricalMarketDataDrainerService)({ cancelScheduledDrain: Effect.void })
    ])
);
const testLayer = Layer.merge(DatabaseKeyDerivationService.layer, lifecycleLayer).pipe(
    Layer.provideMerge(Workload.layer),
    Layer.provideMerge(Layer.mergeAll(databaseLayer, FetchHttpClient.layer)),
    Layer.provideMerge(Reactivity.layer)
);
const derive = Effect.flatMap(DatabaseKeyDerivationService, service => service.derive());
const passSteps = (times: number) => Effect.repeat(TestClock.adjust('16 millis'), { times });
const deriveSteps = (times: number) => Effect.tap(Effect.forkChild(derive), () => passSteps(times));
const changePin = (nextPin: string | null, onChanged: Effect.Effect<void> = Effect.void) =>
    Effect.flatMap(DatabaseLifecycleService, lifecycle =>
        lifecycle.run(DatabaseLifecycleOperationEnum.REKEY, Effect.andThen(persistDatabaseKey(nextPin), onChanged))
    );
const replaceDatabase = (work: Effect.Effect<void>) =>
    Effect.flatMap(DatabaseLifecycleService, lifecycle =>
        lifecycle.run(DatabaseLifecycleOperationEnum.RESET, Effect.andThen(lifecycle.close(), work))
    );
const holdCheck = (duration: Duration.Input) =>
    void nextOpens.push(
        Effect.addFinalizer(() => record('check closed')).pipe(Effect.andThen(Effect.sleep(duration)), Effect.andThen(inertSqlClient))
    );
const refreshPin = Effect.flatMap(AuthService, service => service.ensurePinBackgroundAccessibility()).pipe(
    Effect.provide(
        Layer.effect(AuthService, AuthService.make).pipe(
            Layer.provide([
                Layer.mock(DatabaseLifecycleService)({}),
                Layer.mock(DatabaseRekeyService)({}),
                Layer.mock(PinAttemptService)({}),
                Layer.mock(WidgetSnapshotService)({ unlock: emptyFn })
            ])
        )
    )
);

const expectNextRunToStoreKey = Effect.gen(function* () {
    const workload = yield* Workload;

    yield* workload.unblock;
    yield* workload.run(Effect.void);
    yield* Fiber.join(yield* deriveSteps(20));
    expect(readRecord()).toEqual({ salt, key });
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
        resetSecureStore();
        secrets.set('user_pin', pin);
        database.salt = salt;
        database.rawKey = `x'${key}${salt}'`;
        nextOpens.length = 0;
        nextWrites.length = 0;
        nextReads.length = 0;
        events.length = 0;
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

    it.effect('makes a PIN change wait for a key check that ends within five seconds', () =>
        Effect.gen(function* () {
            secrets.set(RAW_KEY_ENTRY, nearlyDone);
            holdCheck('4 seconds');

            const deriving = yield* deriveSteps(20);
            const changing = yield* Effect.forkChild(changePin('5678', record('changed')));
            yield* TestClock.adjust('10 seconds');
            yield* Fiber.join(changing);
            yield* Fiber.join(deriving);

            expect(events).toEqual(['check closed', 'changed']);
            expect(secrets.has(RAW_KEY_ENTRY)).toBe(false);
        }).pipe(Effect.provide(testLayer))
    );

    it.effect.each([
        ['the PIN is removed', null],
        ['the PIN is replaced', '5678'],
        ['a backup with the same PIN is imported', pin]
    ] as const)('drops the key of a check that outlasts the five-second wait when %s', ([, nextPin]) =>
        Effect.gen(function* () {
            secrets.set(RAW_KEY_ENTRY, nearlyDone);
            holdCheck('1 minute');

            const deriving = yield* deriveSteps(20);
            const changing = yield* Effect.forkChild(changePin(nextPin, record('changed')));
            yield* TestClock.adjust('5 seconds');
            yield* Fiber.join(changing);
            yield* TestClock.adjust('1 minute');
            yield* Fiber.join(deriving);
            expect(events).toEqual(['check closed', 'changed']);
            expect(secrets.get('user_pin') ?? null).toBe(nextPin);
            expect(secrets.has(RAW_KEY_ENTRY)).toBe(false);

            secrets.set('user_pin', pin);
            secrets.set(RAW_KEY_ENTRY, nearlyDone);
            yield* expectNextRunToStoreKey;
        }).pipe(Effect.provide(testLayer))
    );

    it.effect('closes a running key check before a reset closes and deletes the database', () =>
        Effect.gen(function* () {
            secrets.set(RAW_KEY_ENTRY, nearlyDone);
            holdCheck('1 minute');

            const deriving = yield* deriveSteps(20);
            const resetting = yield* Effect.forkChild(replaceDatabase(Effect.andThen(record('files deleted'), persistDatabaseKey(null))));
            yield* TestClock.adjust('5 seconds');
            yield* Fiber.join(resetting);
            yield* TestClock.adjust('1 minute');
            yield* Fiber.join(deriving);

            expect(events).toEqual(['check closed', 'database closed', 'files deleted']);
            expect(secrets.size).toBe(0);
        }).pipe(Effect.provide(testLayer))
    );

    it.effect('does not start a delayed key check while the database file is being replaced', () =>
        Effect.gen(function* () {
            const heldWrite = Promise.withResolvers<void>();
            secrets.set(RAW_KEY_ENTRY, nearlyDone);
            nextWrites.push(Promise.resolve(), heldWrite.promise);
            nextOpens.push(Effect.andThen(record('check opened'), inertSqlClient));

            const deriving = yield* deriveSteps(20);
            const replacing = yield* Effect.forkChild(
                replaceDatabase(Effect.andThen(Effect.sleep('1 second'), Effect.andThen(record('file replaced'), persistDatabaseKey(null))))
            );
            yield* TestClock.adjust('5 seconds');
            expect(events).toEqual(['database closed']);
            heldWrite.resolve();
            yield* passSteps(5);
            expect(events).toEqual(['database closed']);
            yield* TestClock.adjust('1 second');
            yield* Fiber.join(replacing);
            yield* Fiber.join(deriving);

            expect(events).toEqual(['database closed', 'file replaced']);
            expect(secrets.size).toBe(0);
        }).pipe(Effect.provide(testLayer))
    );

    it.effect('still stores the key when the replacement that stopped its check fails', () =>
        Effect.gen(function* () {
            const lifecycle = yield* DatabaseLifecycleService;
            secrets.set(RAW_KEY_ENTRY, nearlyDone);
            holdCheck('1 minute');

            const deriving = yield* deriveSteps(20);
            const replacing = yield* Effect.forkChild(
                Effect.exit(lifecycle.run(DatabaseLifecycleOperationEnum.RESET, Effect.die('nothing was replaced')))
            );
            yield* TestClock.adjust('5 seconds');
            expect(Exit.isFailure(yield* Fiber.join(replacing))).toBe(true);
            yield* TestClock.adjust('1 minute');
            yield* Fiber.join(deriving);
            yield* expectNextRunToStoreKey;
        }).pipe(Effect.provide(testLayer))
    );

    it.effect.each([
        ['the PIN is replaced', '5678'],
        ['the PIN is removed', null]
    ] as const)('keeps the current PIN when %s while the startup refresh waits for its read', ([, nextPin]) =>
        Effect.gen(function* () {
            const heldRead = Promise.withResolvers<void>();
            nextReads.push(heldRead.promise);

            const refreshing = yield* Effect.forkChild(refreshPin);
            yield* passSteps(5);
            const changing = yield* Effect.forkChild(changePin(nextPin));
            yield* passSteps(5);
            heldRead.resolve();
            yield* Fiber.join(refreshing);
            yield* Fiber.join(changing);

            expect(secrets.get('user_pin') ?? null).toBe(nextPin);
        }).pipe(Effect.provide(testLayer))
    );

    it.effect.each([
        ['is replaced', '5678'],
        ['is removed', null]
    ] as const)('keeps the current PIN when the startup refresh begins while the PIN %s', ([, nextPin]) =>
        Effect.gen(function* () {
            const heldDelete = Promise.withResolvers<void>();
            const heldRead = Promise.withResolvers<void>();
            nextWrites.push(heldDelete.promise);
            nextReads.push(heldRead.promise);

            const changing = yield* Effect.forkChild(changePin(nextPin));
            yield* passSteps(5);
            const refreshing = yield* Effect.forkChild(refreshPin);
            yield* passSteps(5);
            heldDelete.resolve();
            yield* passSteps(5);
            heldRead.resolve();
            yield* Fiber.join(changing);
            yield* Fiber.join(refreshing);

            expect(secrets.get('user_pin') ?? null).toBe(nextPin);
        }).pipe(Effect.provide(testLayer))
    );

    it.effect('waits for a slow keychain write instead of leaving the key turned off', () =>
        Effect.gen(function* () {
            const heldWrite = Promise.withResolvers<void>();
            secrets.set(RAW_KEY_ENTRY, nearlyDone);
            nextWrites.push(Promise.resolve(), heldWrite.promise);

            const deriving = yield* deriveSteps(20);
            yield* TestClock.adjust('10 seconds');
            expect(openSqliteClient).not.toHaveBeenCalled();
            heldWrite.resolve();
            yield* Fiber.join(deriving);

            expect(readRecord()).toEqual({ salt, key });
        }).pipe(Effect.provide(testLayer))
    );

    it.effect('waits for a slow keychain read instead of deriving a turned-off key again', () =>
        Effect.gen(function* () {
            const heldRead = Promise.withResolvers<void>();
            secrets.set(RAW_KEY_ENTRY, turnedOffKey);
            nextReads.push(Promise.resolve(), heldRead.promise);

            const deriving = yield* deriveSteps(5);
            yield* TestClock.adjust('10 seconds');
            expect(deriving.pollUnsafe()).toBeUndefined();
            heldRead.resolve();
            yield* Fiber.join(deriving);

            expect(openSqliteClient).not.toHaveBeenCalled();
            expect(readRecord()).toEqual({ salt, key: null });
        }).pipe(Effect.provide(testLayer))
    );

    it.effect('saves no more progress once the same PIN is stored again', () =>
        Effect.gen(function* () {
            const deriving = yield* deriveSteps(30);

            yield* persistDatabaseKey(pin);
            yield* passSteps(50);
            const isStopped = deriving.pollUnsafe() !== undefined;
            yield* Fiber.interrupt(deriving);

            expect(isStopped).toBe(true);
            expect(secrets.has(RAW_KEY_ENTRY)).toBe(false);
        }).pipe(Effect.provide(testLayer))
    );

    it.effect.each([
        ['the last checkpoint', 0, 0],
        ['the turned-off key', 1, 1],
        ['the finished key', 2, 1]
    ] as const)('leaves nothing behind when the PIN is removed while %s is being written', ([, earlierWrites, expectedChecks]) =>
        Effect.gen(function* () {
            const heldWrite = Promise.withResolvers<void>();
            secrets.set(RAW_KEY_ENTRY, nearlyDone);
            nextWrites.push(...Array.from({ length: earlierWrites }, () => Promise.resolve()), heldWrite.promise);

            const deriving = yield* deriveSteps(20);
            expect(nextWrites).toHaveLength(0);
            const removing = yield* Effect.forkChild(persistDatabaseKey(null));
            yield* passSteps(5);
            heldWrite.resolve();
            yield* Fiber.join(removing);
            yield* passSteps(20);
            yield* Fiber.join(deriving);

            expect(openSqliteClient).toHaveBeenCalledTimes(expectedChecks);
            expect(secrets.size).toBe(0);
        }).pipe(Effect.provide(testLayer))
    );

    it.effect('deletes a leftover key on a later start when its deletion failed with the PIN removal', () =>
        Effect.gen(function* () {
            secrets.set(RAW_KEY_ENTRY, finishedKey);
            failures.delete = RAW_KEY_ENTRY;

            yield* persistDatabaseKey(null);
            yield* derive;
            expect([...secrets.keys()]).toEqual([RAW_KEY_ENTRY]);

            failures.delete = '';
            yield* derive;
            expect(secrets.size).toBe(0);
        }).pipe(Effect.provide(testLayer))
    );

    it.effect('keeps the stored key when the PIN cannot be read', () =>
        Effect.gen(function* () {
            secrets.set(RAW_KEY_ENTRY, finishedKey);
            failures.get = 'user_pin';

            expect(Exit.isFailure(yield* Effect.exit(derive))).toBe(true);
            expect(readRecord()).toEqual({ salt, key });
        }).pipe(Effect.provide(testLayer))
    );

    it.effect('keeps a key stored for a new PIN while a leftover key is still being deleted', () =>
        Effect.gen(function* () {
            const heldDelete = Promise.withResolvers<void>();
            secrets.delete('user_pin');
            nextWrites.push(heldDelete.promise);

            const cleaning = yield* deriveSteps(1);
            const storing = yield* Effect.forkChild(
                Effect.andThen(
                    persistDatabaseKey(pin),
                    Effect.sync(() => void secrets.set(RAW_KEY_ENTRY, finishedKey))
                )
            );
            yield* passSteps(5);
            heldDelete.resolve();
            yield* Fiber.join(storing);
            yield* Fiber.join(cleaning);

            expect(nextWrites).toHaveLength(0);
            expect(secrets.get('user_pin')).toBe(pin);
            expect(readRecord()).toEqual({ salt, key });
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
