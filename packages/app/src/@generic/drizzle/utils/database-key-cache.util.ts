import * as Effect from 'effect/Effect';
import * as Ref from 'effect/Ref';
import * as Semaphore from 'effect/Semaphore';
import * as SecureStore from 'expo-secure-store';

import { isNotEmptyString } from '@rnw-community/shared';

import { PIN_KEY } from '../../../auth/constant/pin-key.constant';
import { PIN_SECURE_STORE_OPTIONS } from '../../../auth/constant/pin-secure-store-options.constant';
import { RAW_DATABASE_KEY, RAW_DATABASE_KEY_OPTIONS } from '../constant/raw-database-key.constant';

import { readDatabaseKey } from './read-database-key.util';

const lock = Semaphore.makeUnsafe(1);
const currentLease = Ref.makeUnsafe({});

const runLocked = <A>(effect: Effect.Effect<A>) => lock.withPermit(Effect.uninterruptible(effect));

const deleteCachedKey = Effect.promise(() => SecureStore.deleteItemAsync(RAW_DATABASE_KEY, RAW_DATABASE_KEY_OPTIONS)).pipe(
    Effect.ignoreCause
);

export const databaseKeyCache = {
    runInOrder: runLocked,
    refreshPin: runLocked(
        Effect.flatMap(readDatabaseKey, pin =>
            isNotEmptyString(pin) ? Effect.promise(() => SecureStore.setItemAsync(PIN_KEY, pin, PIN_SECURE_STORE_OPTIONS)) : Effect.void
        )
    ),
    invalidate: (persistPin: Effect.Effect<void>) =>
        runLocked(Effect.suspend(() => Ref.set(currentLease, {})).pipe(Effect.andThen(deleteCachedKey), Effect.andThen(persistPin))),
    acquire: runLocked(
        Effect.gen(function* () {
            const pin = yield* readDatabaseKey;
            const lease = yield* Ref.get(currentLease);

            if (!isNotEmptyString(pin)) {
                yield* deleteCachedKey;
            }

            return {
                pin,
                publish: (write: Effect.Effect<void>) =>
                    runLocked(
                        Effect.flatMap(Ref.get(currentLease), current =>
                            current === lease ? Effect.as(write, true) : Effect.succeed(false)
                        )
                    )
            };
        })
    )
};
