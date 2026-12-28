import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Schema from 'effect/Schema';
import * as SecureStore from 'expo-secure-store';

import { PIN_SECURE_STORE_OPTIONS } from '../../../auth/constant/pin-secure-store-options.constant';
import { RAW_DATABASE_KEY } from '../constant/raw-database-key.constant';

export class RawDatabaseKeyStore extends Context.Service<RawDatabaseKeyStore>()('@budgie/app/RawDatabaseKeyStore', {
    make: Effect.sync(() => {
        const SaltSchema = Schema.String.check(Schema.isPattern(/^[\da-f]{32}$/u));
        const KeySchema = Schema.String.check(Schema.isPattern(/^[\da-f]{64}$/u));
        const RecordSchema = Schema.Union([
            Schema.Struct({ salt: SaltSchema, key: Schema.NullOr(KeySchema) }),
            Schema.Struct({
                salt: SaltSchema,
                completedRounds: Schema.Int.check(Schema.isGreaterThan(0)),
                chain: Schema.String.check(Schema.isPattern(/^[\da-f]{128}$/u)),
                accumulator: KeySchema
            })
        ]);
        const RecordJsonSchema = Schema.fromJsonString(RecordSchema);

        return {
            read: Effect.promise(() => SecureStore.getItemAsync(RAW_DATABASE_KEY, PIN_SECURE_STORE_OPTIONS)).pipe(
                Effect.flatMap(Schema.decodeUnknownEffect(RecordJsonSchema)),
                Effect.orElseSucceed(() => null),
                Effect.catchDefect(() => Effect.succeed(null))
            ),
            write: (record: typeof RecordSchema.Type) =>
                Schema.encodeEffect(RecordJsonSchema)(record).pipe(
                    Effect.catch(() => Effect.die('The raw database key record is malformed')),
                    Effect.flatMap(value =>
                        Effect.promise(() => SecureStore.setItemAsync(RAW_DATABASE_KEY, value, PIN_SECURE_STORE_OPTIONS))
                    )
                )
        };
    })
}) {
    static readonly layer = Layer.effect(RawDatabaseKeyStore, RawDatabaseKeyStore.make);
}
