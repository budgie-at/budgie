import { Db } from '@budgie/contracts';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import type { SyncLocalRowInterface } from '../interface/sync-local-row.interface';
import type { SyncPlainEditRowInterface } from '../interface/sync-plain-edit-row.interface';

const IS_SAME_RECORD = 'x.sync_zone = t.sync_zone AND x.sync_id = t.sync_id';

const IS_PENDING = `EXISTS (SELECT 1 FROM sync_pending x WHERE ${IS_SAME_RECORD})`;
const HAS_MERGE = `EXISTS (SELECT 1 FROM sync_record x WHERE ${IS_SAME_RECORD} AND instr(x.payload, 'TransactionSyncId') > 0)`;

export class SyncPlainEditRepository extends Context.Service<SyncPlainEditRepository>()('@budgie/cloud-sync/SyncPlainEditRepository', {
    make: Effect.succeed({
        findBlocked: (keys: readonly { readonly syncZone: string; readonly syncId: string }[]) =>
            Db.unsafeRead<{ readonly blocked: number }>(
                `SELECT 1 AS blocked FROM (
                    SELECT json_extract(value, '$.syncZone') AS sync_zone, json_extract(value, '$.syncId') AS sync_id FROM json_each(?)
                ) t WHERE ${IS_PENDING} OR ${HAS_MERGE} LIMIT 1`,
                [JSON.stringify(keys)]
            ),
        findSettled: (keys: readonly { readonly syncZone: string; readonly syncId: string }[], isReadback: boolean) =>
            Db.unsafeRead<SyncLocalRowInterface>(
                `SELECT t.rowid AS localRowId, t.* FROM json_each(?) ids
                INNER JOIN transactions t ON t.sync_zone = json_extract(ids.value, '$.syncZone') AND t.sync_id = json_extract(ids.value, '$.syncId')
                WHERE t.refund_auto_pair_disabled = 0 AND NOT EXISTS (SELECT 1 FROM sync_outbox x WHERE ${IS_SAME_RECORD})
                    AND NOT ${IS_PENDING} ${isReadback ? '' : `AND NOT ${HAS_MERGE}`}
                    AND NOT EXISTS (SELECT 1 FROM transaction_entries e WHERE e.original_transaction_id = t.id)
                    AND t.id NOT IN (SELECT transaction_id FROM debt_events WHERE transaction_id IS NOT NULL)`,
                [JSON.stringify(keys)]
            ),
        findRows: (tableName: string, column: string, ids: readonly number[]) =>
            Db.unsafeRead<SyncLocalRowInterface>(
                `SELECT rowid AS localRowId, * FROM "${tableName}" WHERE "${column}" IN (SELECT value FROM json_each(?))`,
                [JSON.stringify(ids)]
            ),
        updateRows: (tableName: string, rows: readonly SyncPlainEditRowInterface[]) => {
            const names = Object.keys(rows[0].columns);
            const placeholders = `(?, ${names.map(() => '?').join(', ')})`;

            return Db.mutation(
                { type: 'update', tables: [tableName] },
                Db.query(db =>
                    db.$client.unsafe(
                        `UPDATE "${tableName}" SET ${names.map((name, index) => `"${name}" = edits.column${index + 2}`).join(', ')}
                        FROM (VALUES ${rows.map(() => placeholders).join(', ')}) edits WHERE "${tableName}".rowid = edits.column1`,
                        rows.flatMap(({ expected, columns }) => [expected.localRowId, ...names.map(name => columns[name])])
                    )
                )
            );
        }
    })
}) {
    static readonly layer = Layer.effect(SyncPlainEditRepository, SyncPlainEditRepository.make);
}
