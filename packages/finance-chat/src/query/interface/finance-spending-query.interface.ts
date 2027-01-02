import type { FinanceSpendingFiltersInterface } from './finance-spending-filters.interface';
import type {
    Db,
    DbError,
    LanguageEnum,
    SpendingGroupInterface,
    SpendingKindEnum,
    SpendingMerchantGroupInterface,
    SpendingTotalsInterface,
    SpendingTransactionInterface,
    TransactionFilterInterface,
    TransactionTitleSearchQueryInterface
} from '@budgie/contracts';
import type * as Effect from 'effect/Effect';

export interface FinanceSpendingQueryInterface {
    readonly checkedTotals: (
        filters: FinanceSpendingFiltersInterface,
        defaultInstrumentId: number
    ) => Effect.Effect<
        SpendingTotalsInterface & { readonly incomeComplete: boolean; readonly expenseComplete: boolean; readonly hasActivity: boolean },
        DbError,
        Db
    >;
    readonly byCategory: (
        kind: SpendingKindEnum,
        filters: FinanceSpendingFiltersInterface,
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
    ) => Effect.Effect<readonly SpendingMerchantGroupInterface[], DbError, Db>;
    readonly largestPurchase: (
        filters: FinanceSpendingFiltersInterface,
        defaultInstrumentId: number
    ) => Effect.Effect<
        (Pick<SpendingTransactionInterface, 'title' | 'operatedAt' | 'amount'> & { readonly isValued: boolean }) | undefined,
        DbError,
        Db
    >;
    readonly findTransactions: (
        query: TransactionTitleSearchQueryInterface
    ) => Effect.Effect<readonly SpendingTransactionInterface[], DbError, Db>;
}
