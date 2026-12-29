import { Db } from '@budgie/contracts';
import * as SqliteClient from '@effect/sql-sqlite-react-native/SqliteClient';
import { hmac } from '@noble/hashes/hmac.js';
import { sha512 } from '@noble/hashes/sha2.js';
import { bytesToHex, hexToBytes, utf8ToBytes } from '@noble/hashes/utils.js';
import * as Cause from 'effect/Cause';
import * as Clock from 'effect/Clock';
import * as Context from 'effect/Context';
import * as Duration from 'effect/Duration';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Reactivity from 'effect/reactivity/Reactivity';
import * as Schema from 'effect/Schema';

import { isDefined, isNotEmptyString } from '@rnw-community/shared';

import { Workload } from '../../service/workload.service';
import { waitForIdle } from '../../utils/wait-for-idle.util';
import { DB_NAME } from '../constant/db-name.constant';
import { advancePbkdf2 } from '../utils/advance-pbkdf2.util';
import { databaseKeyCache } from '../utils/database-key-cache.util';
import { liveDatabaseGate } from '../utils/live-database-gate.util';
import { openSqliteClient } from '../utils/open-sqlite-client.util';
import { startPbkdf2 } from '../utils/start-pbkdf2.util';
import { toSqlcipherRawKey } from '../utils/to-sqlcipher-raw-key.util';

import { RawDatabaseKeyStore } from './raw-database-key-store.service';

import type { Pbkdf2StateInterface } from './interface/pbkdf2-state.interface';

export class DatabaseKeyDerivationService extends Context.Service<DatabaseKeyDerivationService>()(
    '@budgie/app/DatabaseKeyDerivationService',
    {
        make: Effect.gen(function* () {
            const workload = yield* Workload;
            const rawDatabaseKeyStore = yield* RawDatabaseKeyStore;
            const reactivity = yield* Reactivity.Reactivity;
            const sqlcipherRounds = 256_000;
            const roundsPerBatch = 4;
            const maxRoundsPerStep = 32;
            const maxStepMillis = 4;
            const roundsPerCheckpoint = 2_048;
            const minPauseMillis = 16;
            const pausePerStepMillis = 4;
            const maxPauseMillis = 1_000;
            const SaltRowsSchema = Schema.Array(Schema.Struct({ cipher_salt: Schema.String }));

            const readSalt = Effect.fnUntraced(function* () {
                const { $primary } = yield* Db;
                const rows = yield* SqliteClient.withAsyncQuery($primary.$client`PRAGMA cipher_salt`);

                return (yield* Schema.decodeUnknownEffect(SaltRowsSchema)(rows)).at(0)?.cipher_salt ?? null;
            });

            const runStep = Effect.fnUntraced(function* (keyedPin: ReturnType<typeof hmac.create>, previous: Pbkdf2StateInterface) {
                const startedAt = yield* Clock.currentTimeMillis;
                let state = previous;

                do {
                    state = advancePbkdf2(keyedPin, state, roundsPerBatch - (state.completedRounds % roundsPerBatch));
                } while (state.completedRounds % maxRoundsPerStep !== 0 && (yield* Clock.currentTimeMillis) - startedAt < maxStepMillis);

                yield* Effect.sleep(
                    Duration.millis(
                        Math.min(
                            maxPauseMillis,
                            Math.max(minPauseMillis, pausePerStepMillis * ((yield* Clock.currentTimeMillis) - startedAt))
                        )
                    )
                );

                return state;
            });

            const runToCompletionInLane = <A>(effect: Effect.Effect<A>): Effect.Effect<A> =>
                workload.awaitBackgroundAllowed.pipe(
                    Effect.andThen(workload.run(Effect.uninterruptible(effect))),
                    Effect.catchCauseIf(Cause.hasInterruptsOnly, () => runToCompletionInLane(effect))
                );

            const writeProgress = (salt: string, state: Pbkdf2StateInterface) =>
                rawDatabaseKeyStore.write({
                    salt,
                    completedRounds: state.completedRounds,
                    chain: bytesToHex(state.chain),
                    accumulator: bytesToHex(state.accumulator)
                });

            const storeWhenItOpensDatabase = Effect.fnUntraced(
                function* (publish: Effect.Success<typeof databaseKeyCache.acquire>['publish'], salt: string, state: Pbkdf2StateInterface) {
                    const key = bytesToHex(state.accumulator);

                    if (yield* publish(rawDatabaseKeyStore.write({ salt, key: null }))) {
                        const openOnce = openSqliteClient(DB_NAME, toSqlcipherRawKey(key, salt)).pipe(
                            Effect.scoped,
                            Effect.provideService(Reactivity.Reactivity, reactivity)
                        );

                        const isChecked = yield* liveDatabaseGate.check(openOnce);

                        yield* publish(isChecked ? rawDatabaseKeyStore.write({ salt, key }) : writeProgress(salt, state));
                    }
                },
                Effect.catchTags({ DatabaseOpenError: () => Effect.logWarning('database-key-derivation:key-rejected') })
            );

            return {
                derive: Effect.fn('DatabaseKeyDerivationService.derive')(function* () {
                    const { pin, publish } = yield* databaseKeyCache.acquire;
                    const salt = yield* readSalt();

                    if (!isNotEmptyString(pin) || !isDefined(salt)) {
                        return;
                    }

                    const storedRecord = yield* rawDatabaseKeyStore.read;
                    const record = storedRecord?.salt === salt ? storedRecord : null;

                    if (isDefined(record) && 'key' in record) {
                        return;
                    }

                    const keyedPin = hmac.create(sha512, utf8ToBytes(pin));
                    let state = isDefined(record)
                        ? {
                              completedRounds: record.completedRounds,
                              chain: hexToBytes(record.chain),
                              accumulator: hexToBytes(record.accumulator)
                          }
                        : startPbkdf2(keyedPin, hexToBytes(salt));

                    while (state.completedRounds < sqlcipherRounds) {
                        yield* workload.awaitBackgroundAllowed;
                        yield* workload.awaitForegroundIdle;
                        yield* waitForIdle;
                        state = yield* runStep(keyedPin, state);

                        if (
                            state.completedRounds % roundsPerCheckpoint === 0 &&
                            !(yield* runToCompletionInLane(publish(writeProgress(salt, state))))
                        ) {
                            return;
                        }
                    }

                    yield* runToCompletionInLane(storeWhenItOpensDatabase(publish, salt, state));
                })
            };
        })
    }
) {
    static readonly layer = Layer.effect(DatabaseKeyDerivationService, DatabaseKeyDerivationService.make).pipe(
        Layer.provide([RawDatabaseKeyStore.layer, Reactivity.layer])
    );
}
