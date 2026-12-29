import { SettingsRepository } from '@budgie/contracts';
import * as SqliteClient from '@effect/sql-sqlite-react-native/SqliteClient';
import { format } from 'date-fns/format';
import * as Cause from 'effect/Cause';
import * as Context from 'effect/Context';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Schema from 'effect/Schema';
import { Directory, File, Paths } from 'expo-file-system';
import { zip } from 'react-native-zip-archive';

import { isDefined } from '@rnw-community/shared';

import { PORTABLE_COPY_STATEMENTS } from '../../@generic/drizzle/constant/portable-copy-statements.constant';
import { DatabaseRekeyService } from '../../@generic/drizzle/service/database-rekey.service';
import { readDatabaseKey } from '../../@generic/drizzle/utils/read-database-key.util';
import { deleteIfExists } from '../../@generic/utils/delete-if-exists.util';
import { toNativePath } from '../../@generic/utils/to-native-path.util';
import { BackupDirectoryPickerError } from '../error/backup-directory-picker.error';
import { shareCacheFile } from '../utils/share-cache-file.util';

export class DatabaseExportService extends Context.Service<DatabaseExportService>()('@budgie/app/DatabaseExportService', {
    make: Effect.gen(function* () {
        const settingsRepository = yield* SettingsRepository;
        const databaseRekeyService = yield* DatabaseRekeyService;
        const isPickerCancellation = Schema.is(
            Schema.Struct({ code: Schema.Literals(['ERR_FILE_PICKING_CANCELLED', 'ERR_PICKER_CANCELLED']) })
        );
        const removeCacheFile = (file: File) =>
            Effect.sync(() => {
                deleteIfExists(file);
            });
        const writeArchive = Effect.fnUntraced(function* (archive: File) {
            const key = yield* readDatabaseKey;

            yield* Effect.acquireUseRelease(
                Effect.sync(() => new File(Paths.cache, archive.name.replace(/\.zip$/u, ''))),
                databaseCopy =>
                    databaseRekeyService
                        .exportEncryptedCopy(toNativePath(databaseCopy.uri), key, PORTABLE_COPY_STATEMENTS)
                        .pipe(
                            SqliteClient.withAsyncQuery,
                            Effect.andThen(Effect.promise(() => zip([toNativePath(databaseCopy.uri)], toNativePath(archive.uri))))
                        ),
                removeCacheFile
            );
        });

        return {
            saveBackup: Effect.fn('DatabaseExportService.saveBackup')(function* () {
                const directory = yield* Effect.tryPromise({
                    try: () => Directory.pickDirectoryAsync(),
                    catch: cause => BackupDirectoryPickerError.make({ cause })
                }).pipe(
                    Effect.catchTags({
                        BackupDirectoryPickerError: error =>
                            isPickerCancellation(error.cause) ? Effect.succeed(null) : Effect.die(error.cause)
                    })
                );

                if (!isDefined(directory)) {
                    return false;
                }

                const startedAt = yield* DateTime.nowAsDate;

                yield* Effect.acquireUseRelease(
                    Effect.sync(() => new File(Paths.cache, `budgie-backup-${format(startedAt, 'yyyy-MM-dd-HHmmssSSS')}.db.zip`)),
                    archive =>
                        writeArchive(archive).pipe(
                            Effect.andThen(
                                Effect.tryPromise({
                                    try: () => archive.copy(directory),
                                    catch: cause => new Cause.UnknownError(cause)
                                }).pipe(Effect.catch(error => Effect.die(error.cause)))
                            )
                        ),
                    removeCacheFile
                );
                const backedUpAt = yield* DateTime.nowAsDate;
                yield* settingsRepository.update({ lastBackupAt: backedUpAt });

                return true;
            }),
            exportAndShare: Effect.fn('DatabaseExportService.exportAndShare')(function* () {
                yield* shareCacheFile('budgie-backup', 'db.zip', writeArchive, { mimeType: 'application/zip', UTI: 'public.zip-archive' });
            })
        };
    })
}) {
    static readonly layer = Layer.effect(DatabaseExportService, DatabaseExportService.make).pipe(
        Layer.provide([DatabaseRekeyService.layer, SettingsRepository.layer])
    );
}
