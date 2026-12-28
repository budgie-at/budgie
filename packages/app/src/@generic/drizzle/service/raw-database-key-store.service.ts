import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Schema from 'effect/Schema';
import * as SecureStore from 'expo-secure-store';

import { RAW_DATABASE_KEY, RAW_DATABASE_KEY_OPTIONS } from '../constant/raw-database-key.constant';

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
            read: Effect.promise(() => SecureStore.getItemAsync(RAW_DATABASE_KEY, RAW_DATABASE_KEY_OPTIONS)).pipe(
                Effect.flatMap(Schema.decodeUnknownEffect(RecordJsonSchema)),
                Effect.orElseSucceed(() => null)
            ),
            write: (record: typeof RecordSchema.Type) =>
                Schema.encodeEffect(RecordJsonSchema)(record).pipe(
                    Effect.catch(() => Effect.die('The raw database key record is malformed')),
                    Effect.flatMap(value =>
                        Effect.promise(() => SecureStore.setItemAsync(RAW_DATABASE_KEY, value, RAW_DATABASE_KEY_OPTIONS))
                    )
                )
        };
    })
}) {
    static readonly layer = Layer.effect(RawDatabaseKeyStore, RawDatabaseKeyStore.make);
}
