import { SettingsRepository } from '@budgie/contracts';
import * as Arr from 'effect/Array';
import * as Cause from 'effect/Cause';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Exit from 'effect/Exit';
import * as Layer from 'effect/Layer';
import { File } from 'expo-file-system';

import { isNotEmptyString } from '@rnw-community/shared';

import { DATABASE_DIRECTORY } from '../../@generic/drizzle/constant/database-directory.constant';
import { DatabaseRekeyService } from '../../@generic/drizzle/service/database-rekey.service';
import { deleteDatabaseFiles } from '../../@generic/drizzle/utils/delete-database-files.util';
import { readDatabaseKey } from '../../@generic/drizzle/utils/read-database-key.util';
import { reloadApp } from '../../@generic/utils/reload-app.util';
import { DatabaseImportService } from '../../import/service/database-import.service';
import { RESTORE_SAFETY_FILES } from '../constant/restore-safety-files.constant';
import { CloudBackupUnreadableError } from '../error/cloud-backup-unreadable.error';
import { discardRestoreSafetyCopy } from '../utils/discard-restore-safety-copy.util';
import { writeRestoreSafetyCopy } from '../utils/write-restore-safety-copy.util';

import { CloudTransport } from './cloud-transport.service';

import type { CloudBackupGroupInterface } from '../interface/cloud-backup-group.interface';

export class CloudRestoreService extends Context.Service<CloudRestoreService>()('@budgie/app/CloudRestoreService', {
    make: Effect.gen(function* () {
        const cloudTransport = yield* CloudTransport;
        const databaseRekeyService = yield* DatabaseRekeyService;
        const databaseImportService = yield* DatabaseImportService;
        const settingsRepository = yield* SettingsRepository;

        const databaseFile = (name: string): File => new File(DATABASE_DIRECTORY, name);

        const deleteStagingFiles = (): void => {
            deleteDatabaseFiles(databaseFile(RESTORE_SAFETY_FILES.source).uri);
            deleteDatabaseFiles(databaseFile(RESTORE_SAFETY_FILES.target).uri);
        };

        const createSafetyCopy = Effect.fn('CloudRestoreService.createSafetyCopy')(function* (currentKey: string | null) {
            yield* writeRestoreSafetyCopy(currentKey).pipe(Effect.provideService(DatabaseRekeyService, databaseRekeyService));
            databaseFile(RESTORE_SAFETY_FILES.pending).create({ overwrite: true });
            yield* Effect.addFinalizer(exit =>
                Exit.isFailure(exit) && Cause.hasFails(exit.cause) && exit.cause.reasons.every(Cause.isFailReason)
                    ? Effect.sync(discardRestoreSafetyCopy)
                    : Effect.void
            );
        });

        return {
            listBackups: Effect.fn('CloudRestoreService.listBackups')(function* () {
                const backups = yield* cloudTransport.listBackups;
                const datedBackups = backups
                    .map(backup => ({ ...backup, createdAt: new Date(backup.createdAt) }))
                    .filter(backup => Number.isFinite(backup.createdAt.getTime()))
                    .sort((first, second) => second.createdAt.getTime() - first.createdAt.getTime());

                return Object.values(Arr.groupBy(datedBackups, backup => backup.installId)).map(
                    (installBackups): CloudBackupGroupInterface => ({
                        installId: installBackups[0].installId,
                        deviceName: installBackups[0].deviceName,
                        backups: installBackups.map(({ recordName, createdAt, appVersion }) => ({ recordName, createdAt, appVersion }))
                    })
                );
            }),
            restore: Effect.fn('CloudRestoreService.restore')(
                function* (recordName: string) {
                    const storedKey = yield* readDatabaseKey;
                    const targetKey = isNotEmptyString(storedKey) ? storedKey : null;
                    const { isBiometricEnabled, isPinEnabled, cloudBackupEnabled } = yield* settingsRepository.getSettings();
                    const { fileUri, backupKey } = yield* cloudTransport.downloadBackup(recordName);

                    deleteStagingFiles();
                    yield* Effect.promise(() => new File(fileUri).move(databaseFile(RESTORE_SAFETY_FILES.source)));
                    yield* databaseRekeyService.transcodeDatabaseFile(RESTORE_SAFETY_FILES.source, backupKey, RESTORE_SAFETY_FILES.target, {
                        key: targetKey,
                        settings: {
                            isBiometricEnabled,
                            isPinEnabled,
                            cloudBackupEnabled,
                            isOnboardingCompleted: true,
                            lastCloudBackupAt: null
                        }
                    });

                    const targetUri = databaseFile(RESTORE_SAFETY_FILES.target).uri;

                    if (!(yield* databaseImportService.canOpenBackup(targetUri, targetKey))) {
                        return yield* CloudBackupUnreadableError.make({});
                    }

                    yield* databaseImportService
                        .importFromUri(targetUri, targetKey, createSafetyCopy(targetKey))
                        .pipe(Effect.tapDefect(() => reloadApp));
                },
                Effect.ensuring(Effect.sync(deleteStagingFiles))
            )
        };
    })
}) {
    static readonly layer = Layer.effect(CloudRestoreService, CloudRestoreService.make).pipe(
        Layer.provide([CloudTransport.layer, DatabaseRekeyService.layer, DatabaseImportService.layer, SettingsRepository.layer])
    );
}
