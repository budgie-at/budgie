import { getTableColumns } from 'drizzle-orm';
import * as Equal from 'effect/Equal';
import * as Struct from 'effect/Struct';

import { TransactionEntryEntityTable } from '../table/transaction-entry-entity.table';

import type { TransactionEntryCreateEntityInterface } from '../entity/transaction-entry-create-entity.interface';
import type { TransactionEntryEntityInterface } from '../entity/transaction-entry-entity.interface';

const COLUMN_DEFAULTS = Object.fromEntries(
    Object.entries(Struct.omit(getTableColumns(TransactionEntryEntityTable), ['id', 'syncId', 'createdAt', 'updatedAt'])).map(
        ([name, column]) => [name, column.default ?? null]
    )
);

export const isTransactionEntryUnchanged = (
    storedEntry: TransactionEntryEntityInterface,
    replacement: TransactionEntryCreateEntityInterface
): boolean => Equal.equals({ ...storedEntry, ...COLUMN_DEFAULTS, ...replacement }, storedEntry);
