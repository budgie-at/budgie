import type { TransactionEntryCreateEntityInterface } from '../entity/transaction-entry-create-entity.interface';
import type { TransactionEntryEntityInterface } from '../entity/transaction-entry-entity.interface';

export type TransactionEntryUpdateInputInterface = Partial<
    Pick<
        TransactionEntryCreateEntityInterface,
        | 'transactionId'
        | 'accountId'
        | 'categoryId'
        | 'categorySource'
        | 'mccCategoryId'
        | 'type'
        | 'kind'
        | 'amount'
        | 'externalId'
        | 'exchangeRate'
        | 'baseInstrumentId'
        | 'baseExchangeRate'
        | 'baseAmount'
        | 'quotedInstrumentId'
        | 'quotedAmount'
        | 'quotedUnitPrice'
        | 'operationInstrumentId'
        | 'operationAmount'
        | 'toIban'
        | 'providerBalance'
        | 'originalTransactionId'
    > &
        Pick<TransactionEntryEntityInterface, 'createdAt' | 'updatedAt'>
>;
