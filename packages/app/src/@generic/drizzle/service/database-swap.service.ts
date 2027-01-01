import { CloudSyncStateStore } from '@budgie/cloud-sync';
import { logAndContinue } from '@budgie/contracts';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Option from 'effect/Option';
import * as Schema from 'effect/Schema';
import { File } from 'expo-file-system';
import * as SecureStore from 'expo-secure-store';

import { isDefined } from '@rnw-community/shared';

import { PIN_SECURE_STORE_OPTIONS } from '../../../auth/constant/pin-secure-store-options.constant';
import { IMPORTED_CLOUD_SYNC_STATE } from '../../../cloud-sync/constant/imported-cloud-sync-state.constant';
import { cloudSyncStateStoreLayer } from '../../../cloud-sync/layer/cloud-sync-state-store.layer';
import { DATABASE_DIRECTORY } from '../constant/database-directory.constant';
import { DB_NAME } from '../constant/db-name.constant';
import { REPLACED_DATABASE_PREFIX } from '../constant/replaced-database-prefix.constant';
import { DatabaseIntegrityError } from '../error/database-integrity.error';
import { deleteDatabaseFiles } from '../utils/delete-database-files.util';
import { persistDatabaseKey } from '../utils/persist-database-key.util';

export class DatabaseSwapService extends Context.Service<DatabaseSwapService>()('@budgie/app/DatabaseSwapService', {
    make: Effect.gen(function* () {
        const cloudSyncStateStore = yield* CloudSyncStateStore;
        const swapKey = 'database_swap';
        const DatabaseSwapSchema = Schema.Struct({
            key: Schema.NullOr(Schema.String),
            backupName: Schema.String,
            isImport: Schema.Boolean,
            wasOriginalMissing: Schema.optionalKey(Schema.Boolean)
        });
        const DatabaseSwapJsonSchema = Schema.fromJsonString(DatabaseSwapSchema);
        const read = Effect.promise(() => SecureStore.getItemAsync(swapKey, PIN_SECURE_STORE_OPTIONS)).pipe(
            Effect.map(value => Option.getOrNull(Option.flatMap(Option.fromNullOr(value), Schema.decodeOption(DatabaseSwapJsonSchema))))
        );
        const begin = Effect.fn('DatabaseSwapService.begin')(function* (swap: typeof DatabaseSwapSchema.Type) {
            const encodedSwap = yield* Schema.encodeEffect(DatabaseSwapJsonSchema)(swap).pipe(Effect.orDie);

            yield* Effect.promise(() => SecureStore.setItemAsync(swapKey, encodedSwap, PIN_SECURE_STORE_OPTIONS));
        });
        const end = Effect.promise(() => SecureStore.deleteItemAsync(swapKey, PIN_SECURE_STORE_OPTIONS));

        return {
            read,
            ensureIdle: Effect.gen(function* () {
                const pendingSwap = yield* read;

                if (isDefined(pendingSwap)) {
                    return yield* DatabaseIntegrityError.make();
                }
            }),
            begin,
            commit: Effect.fn('DatabaseSwapService.commit')(function* (swap: typeof DatabaseSwapSchema.Type) {
                yield* persistDatabaseKey(swap.key);

                if (swap.isImport) {
                    yield* cloudSyncStateStore.update(IMPORTED_CLOUD_SYNC_STATE);
                    yield* begin({ ...swap, isImport: false });
                }
            }),
            cleanup: Effect.fn('DatabaseSwapService.cleanup')(
                function* (swap: typeof DatabaseSwapSchema.Type) {
                    yield* Effect.sync(() => {
                        deleteDatabaseFiles(new File(DATABASE_DIRECTORY, `${DB_NAME}.bak`).uri);
                        if (swap.backupName.startsWith(REPLACED_DATABASE_PREFIX)) {
                            deleteDatabaseFiles(new File(DATABASE_DIRECTORY, swap.backupName).uri);
                        }
                    });
                    yield* end;
                },
                effect => logAndContinue(effect)
            ),
            end
        };
    })
}) {
    static readonly layer = Layer.effect(DatabaseSwapService, DatabaseSwapService.make).pipe(Layer.provide(cloudSyncStateStoreLayer));
}
