import { Db } from '@budgie/contracts';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import type { SyncLocalRowInterface } from '../interface/sync-local-row.interface';
import type { SyncPlainEditRowInterface } from '../interface/sync-plain-edit-row.interface';

const IS_SAME_RECORD = 'x.sync_zone = t.sync_zone AND x.sync_id = t.sync_id';

export class SyncPlainEditRepository extends Context.Service<SyncPlainEditRepository>()('@budgie/cloud-sync/SyncPlainEditRepository', {
    make: Effect.succeed({
        findSettled: (keys: readonly { readonly syncZone: string; readonly syncId: string }[]) =>
            Db.unsafeRead<SyncLocalRowInterface>(
                `SELECT t.rowid AS localRowId, t.* FROM json_each(?) ids
                INNER JOIN transactions t ON t.sync_zone = json_extract(ids.value, '$.syncZone') AND t.sync_id = json_extract(ids.value, '$.syncId')
                WHERE t.refund_auto_pair_disabled = 0 AND NOT EXISTS (SELECT 1 FROM sync_outbox x WHERE ${IS_SAME_RECORD})
                    AND NOT EXISTS (SELECT 1 FROM sync_pending x WHERE ${IS_SAME_RECORD})
                    AND NOT EXISTS (SELECT 1 FROM sync_record x WHERE ${IS_SAME_RECORD} AND instr(x.payload, 'TransactionSyncId') > 0)
                    AND NOT EXISTS (SELECT 1 FROM transaction_entries e WHERE e.original_transaction_id = t.id)
                    AND NOT EXISTS (SELECT 1 FROM transaction_rejected_groups g WHERE g.transaction_id = t.id)
                    AND t.id NOT IN (SELECT transaction_id FROM transaction_receipts)
                    AND t.id NOT IN (SELECT transaction_id FROM debt_events WHERE transaction_id IS NOT NULL)`,
                [JSON.stringify(keys)]
            ),
        findChildren: (tableName: string, transactionIds: readonly number[]) =>
            Db.unsafeRead<SyncLocalRowInterface>(
                `SELECT rowid AS localRowId, * FROM "${tableName}" WHERE transaction_id IN (SELECT value FROM json_each(?))`,
                [JSON.stringify(transactionIds)]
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
                        rows.flatMap(({ localId, columns }) => [localId, ...names.map(name => columns[name])])
                    )
                )
            );
        }
    })
}) {
    static readonly layer = Layer.effect(SyncPlainEditRepository, SyncPlainEditRepository.make);
}
