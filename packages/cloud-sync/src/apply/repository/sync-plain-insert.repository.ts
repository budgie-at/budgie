import { Db } from '@budgie/contracts';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { SYNC_ANY_ZONE_SQL } from '../constant/sync-any-zone-sql.constant';

import type { SyncLocalIdInterface } from '../interface/sync-local-id.interface';
import type { SyncCellType } from '../type/sync-cell.type';

const IS_TAKEN = ['transactions', 'transaction_entries', 'transaction_tags', 'sync_outbox', 'sync_pending', 'sync_record']
    .map(tableName => `EXISTS (SELECT 1 FROM ${tableName} x WHERE x.${SYNC_ANY_ZONE_SQL} AND x.sync_id = ids.value)`)
    .join(' OR ');

export class SyncPlainInsertRepository extends Context.Service<SyncPlainInsertRepository>()(
    '@budgie/cloud-sync/SyncPlainInsertRepository',
    {
        make: Effect.succeed({
            findTaken: (syncIds: readonly string[]) =>
                Db.unsafeRead<{ readonly syncId: string }>(`SELECT ids.value AS syncId FROM json_each(?) ids WHERE ${IS_TAKEN}`, [
                    JSON.stringify(syncIds)
                ]).pipe(Effect.map(rows => rows.map(({ syncId }) => syncId))),
            insertRows: (tableName: string, rows: readonly Readonly<Record<string, SyncCellType>>[]) => {
                const names = Object.keys(rows[0]);
                const placeholders = `(${names.map(() => '?').join(', ')})`;

                return Db.mutation(
                    { type: 'insert', tables: [tableName] },
                    Db.query(db =>
                        db.$client.unsafe<SyncLocalIdInterface & { readonly syncId: string }>(
                            `INSERT INTO "${tableName}" (${names.map(name => `"${name}"`).join(', ')}) VALUES ${rows.map(() => placeholders).join(', ')} RETURNING rowid AS localId, sync_id AS syncId`,
                            rows.flatMap(row => names.map(name => row[name]))
                        )
                    )
                );
            }
        })
    }
) {
    static readonly layer = Layer.effect(SyncPlainInsertRepository, SyncPlainInsertRepository.make);
}
