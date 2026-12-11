import { useAtomValue } from '@effect/atom-react/Hooks';
import * as Cause from 'effect/Cause';
import * as Effect from 'effect/Effect';
import * as AsyncResult from 'effect/reactivity/AsyncResult';
import * as Atom from 'effect/reactivity/Atom';
import * as Schema from 'effect/Schema';

import { appRuntime, bootAtomRuntime } from '../../runtime/app.runtime';
import { DatabaseMigrationStatusEnum } from '../enum/database-migration-status.enum';
import { DatabaseOpenError } from '../error/database-open.error';
import { DatabaseMigrationService } from '../service/database-migration.service';

const databaseMigrationAtom = bootAtomRuntime
    .atom(
        Effect.gen(function* () {
            const databaseMigrationService = yield* DatabaseMigrationService;

            performance.mark('budgie:database-ready');
            yield* Effect.all(
                [
                    databaseMigrationService.migrate().pipe(Effect.tap(Effect.sync(() => performance.mark('budgie:migrations-done')))),
                    appRuntime.contextEffect.pipe(Effect.tap(Effect.sync(() => performance.mark('budgie:runtime-ready'))))
                ],
                { concurrency: 'unbounded', discard: true }
            );
        })
    )
    .pipe(Atom.keepAlive);

export const useDatabaseMigration = (): DatabaseMigrationStatusEnum =>
    AsyncResult.match(useAtomValue(databaseMigrationAtom), {
        onInitial: () => DatabaseMigrationStatusEnum.MIGRATING,
        onSuccess: () => DatabaseMigrationStatusEnum.MIGRATED,
        onFailure: ({ cause }) =>
            cause.pipe(Cause.squash, Schema.is(DatabaseOpenError))
                ? DatabaseMigrationStatusEnum.UNOPENABLE
                : DatabaseMigrationStatusEnum.FAILED
    });
