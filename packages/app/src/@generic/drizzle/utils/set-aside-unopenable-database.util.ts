import { CloudSyncStateStore } from '@budgie/cloud-sync';
import * as Clock from 'effect/Clock';
import * as Effect from 'effect/Effect';
import { Directory, File } from 'expo-file-system';

import { DATABASE_DIRECTORY } from '../constant/database-directory.constant';
import { DB_NAME } from '../constant/db-name.constant';
import { UNOPENABLE_DATABASE_PREFIX } from '../constant/unopenable-database-prefix.constant';

import { persistDatabaseKey } from './persist-database-key.util';

export const setAsideUnopenableDatabase = Effect.gen(function* () {
    const databaseFiles = DATABASE_DIRECTORY.list().filter(entry => entry instanceof File && entry.name.startsWith(DB_NAME));
    const setAsideDirectory = new Directory(DATABASE_DIRECTORY, `${UNOPENABLE_DATABASE_PREFIX}${yield* Clock.currentTimeMillis}`);

    setAsideDirectory.create({ intermediates: true });

    yield* Effect.forEach(databaseFiles, entry => Effect.promise(() => entry.move(setAsideDirectory)), { discard: true });
    yield* persistDatabaseKey(null);
    yield* Effect.flatMap(CloudSyncStateStore, store => store.clear);
});
