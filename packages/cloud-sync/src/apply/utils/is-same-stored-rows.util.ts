import { isDefined } from '@rnw-community/shared';

import { getSyncRowKey } from './get-sync-row-key.util';

import type { SyncStoredRowType } from '../type/sync-stored-row.type';

const toKey = ([tableName, { localRowId }]: SyncStoredRowType): string => getSyncRowKey(tableName, String(localRowId));

export const isSameStoredRows = (expected: readonly SyncStoredRowType[], stored: readonly SyncStoredRowType[]): boolean => {
    const storedByKey = new Map(stored.map(entry => [toKey(entry), entry[1]]));

    return (
        stored.length === expected.length &&
        expected.every(entry => {
            const row = storedByKey.get(toKey(entry));

            return isDefined(row) && Object.entries(entry[1]).every(([column, cell]) => row[column] === cell);
        })
    );
};
