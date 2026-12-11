import * as SqliteClient from '@effect/sql-sqlite-react-native/SqliteClient';
import * as Effect from 'effect/Effect';

import { isNotEmptyString } from '@rnw-community/shared';

import { DATABASE_LOCATION } from '../constant/database-location.constant';
import { DatabaseOpenError } from '../error/database-open.error';

export const openSqliteClient = (filename: string, encryptionKey: string | null, verifyConnection = true) =>
    SqliteClient.make({ filename, location: DATABASE_LOCATION, ...(isNotEmptyString(encryptionKey) && { encryptionKey }) }).pipe(
        Effect.tap(client => SqliteClient.withAsyncQuery(client`PRAGMA busy_timeout = 5000`.raw)),
        Effect.tap(client => (verifyConnection ? SqliteClient.withAsyncQuery(client`SELECT count(*) FROM sqlite_master`) : Effect.void)),
        Effect.mapError(cause => DatabaseOpenError.make({ cause })),
        Effect.catchDefect(cause => Effect.fail(DatabaseOpenError.make({ cause })))
    );
