import type { SpendingKindEnum } from '../enum/spending-kind.enum';
import type { SpendingGroupInterface } from './spending-group.interface';
import type { SpendingTotalsInterface } from './spending-totals.interface';
import type { SpendingTransactionInterface } from './spending-transaction.interface';
import type { Db, DbError, LanguageEnum, TransactionFilterInterface, TransactionTitleSearchQueryInterface } from '@budgie/contracts';
import type * as Effect from 'effect/Effect';

export interface FinanceSpendingQueryInterface {
    readonly totals: (
        filters: TransactionFilterInterface,
        defaultInstrumentId: number
    ) => Effect.Effect<SpendingTotalsInterface, DbError, Db>;
    readonly byCategory: (
        kind: SpendingKindEnum,
        filters: TransactionFilterInterface,
        defaultInstrumentId: number,
        language: LanguageEnum
    ) => Effect.Effect<readonly SpendingGroupInterface[], DbError, Db>;
    readonly byTag: (
        kind: SpendingKindEnum,
        filters: TransactionFilterInterface,
        defaultInstrumentId: number
    ) => Effect.Effect<readonly SpendingGroupInterface[], DbError, Db>;
    readonly byAccount: (
        kind: SpendingKindEnum,
        filters: TransactionFilterInterface,
        defaultInstrumentId: number
    ) => Effect.Effect<readonly SpendingGroupInterface[], DbError, Db>;
    readonly byMerchant: (
        kind: SpendingKindEnum,
        filters: TransactionFilterInterface,
        defaultInstrumentId: number
    ) => Effect.Effect<readonly SpendingGroupInterface[], DbError, Db>;
    readonly findTransactions: (
        query: TransactionTitleSearchQueryInterface
    ) => Effect.Effect<readonly SpendingTransactionInterface[], DbError, Db>;
}
