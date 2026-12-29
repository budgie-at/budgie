import { describe, expect, it } from 'bun:test';

import { getTableColumns } from 'drizzle-orm';

import { CategorySourceEnum } from '../src/transaction-entry/enum/category-source.enum';
import { TransactionEntryKindEnum } from '../src/transaction-entry/enum/transaction-entry-kind.enum';
import { TransactionEntryTypeEnum } from '../src/transaction-entry/enum/transaction-entry-type.enum';
import { TransactionEntryEntityTable } from '../src/transaction-entry/table/transaction-entry-entity.table';
import { isTransactionEntryUnchanged } from '../src/transaction-entry/utils/is-transaction-entry-unchanged.util';

import type { TransactionEntryCreateEntityInterface } from '../src/transaction-entry/entity/transaction-entry-create-entity.interface';
import type { TransactionEntryEntityInterface } from '../src/transaction-entry/entity/transaction-entry-entity.interface';

const GENERATED_COLUMNS = new Set(['id', 'syncId', 'createdAt', 'updatedAt']);

const replacement: TransactionEntryCreateEntityInterface = {
    transactionId: 1,
    accountId: 2,
    categoryId: 3,
    mccCategoryId: 4,
    type: TransactionEntryTypeEnum.CREDIT,
    amount: 10
};

const storedEntry: TransactionEntryEntityInterface = {
    ...replacement,
    id: 5,
    syncId: 'sync',
    syncZone: 'personal',
    createdAt: new Date(1000),
    updatedAt: new Date(1000),
    deletedAt: null,
    kind: TransactionEntryKindEnum.PRIMARY,
    categorySource: CategorySourceEnum.USER,
    sequence: 0,
    externalId: null,
    exchangeRate: 1,
    originalTransactionId: null,
    providerBalance: null,
    toIban: null,
    operationAmount: null,
    operationInstrumentId: null,
    quotedUnitPrice: null,
    quotedAmount: null,
    quotedInstrumentId: null,
    baseAmount: null,
    baseExchangeRate: null,
    baseInstrumentId: null
};

describe('isTransactionEntryUnchanged', () => {
    it('accepts a stored entry that a rewrite would store again', () => {
        expect(isTransactionEntryUnchanged(storedEntry, replacement)).toBe(true);
    });

    it('treats an undefined value like the omitted column that the database fills', () => {
        const stored = { ...storedEntry, toIban: 'UA1' };

        expect(isTransactionEntryUnchanged(storedEntry, { ...replacement, kind: undefined, sequence: undefined, toIban: undefined })).toBe(
            true
        );
        expect(isTransactionEntryUnchanged(stored, { ...replacement, toIban: undefined })).toBe(false);
    });

    it('compares an explicit null with the stored value', () => {
        expect(isTransactionEntryUnchanged(storedEntry, { ...replacement, categoryId: null })).toBe(false);
        expect(isTransactionEntryUnchanged({ ...storedEntry, categoryId: null }, { ...replacement, categoryId: null })).toBe(true);
    });

    it.each(Object.keys(getTableColumns(TransactionEntryEntityTable)))('compares %s unless a rewrite generates it', column => {
        expect(isTransactionEntryUnchanged({ ...storedEntry, [column]: 'other' }, replacement)).toBe(GENERATED_COLUMNS.has(column));
    });
});
