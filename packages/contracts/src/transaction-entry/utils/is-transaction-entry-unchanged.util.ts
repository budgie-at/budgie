import { getTableColumns } from 'drizzle-orm';
import * as Equal from 'effect/Equal';
import * as Predicate from 'effect/Predicate';
import * as Struct from 'effect/Struct';

import { TransactionEntryEntityTable } from '../table/transaction-entry-entity.table';

import type { TransactionEntryCreateEntityInterface } from '../entity/transaction-entry-create-entity.interface';
import type { TransactionEntryEntityInterface } from '../entity/transaction-entry-entity.interface';

const WRITTEN_COLUMNS = Struct.omit(getTableColumns(TransactionEntryEntityTable), ['id', 'syncId', 'createdAt', 'updatedAt']);

export const isTransactionEntryUnchanged = (
    storedEntry: TransactionEntryEntityInterface,
    replacement: TransactionEntryCreateEntityInterface
): boolean => {
    const writtenEntry: Partial<TransactionEntryEntityInterface> = replacement;

    return Struct.keys(WRITTEN_COLUMNS).every(name => {
        const value = Predicate.isUndefined(writtenEntry[name]) ? (WRITTEN_COLUMNS[name].default ?? null) : writtenEntry[name];

        return Equal.equals(storedEntry[name], value);
    });
};
