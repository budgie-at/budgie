import {
    AccountBalanceEntityTable,
    AccountEntityTable,
    BankIntegrationEntityTable,
    BudgetCategoryLimitEntityTable,
    BudgetEntityTable,
    BudgetPeriodSnapshotEntityTable,
    BudgetSinkingFundEntityTable,
    CategoryEntityTable,
    DebtEventEntityTable,
    DefaultCategoryTranslationEntityTable,
    ExchangeRateEntityTable,
    HistoricalExchangeRateEntityTable,
    InstrumentDailyMarketPriceEntityTable,
    InstrumentEntityTable,
    RecurringSeriesEntityTable,
    RecurringSeriesTransactionEntityTable,
    SettingsEntityTable,
    SyncEntityTable,
    TransactionEntityTable,
    TransactionEntryEntityTable,
    TransactionTagsEntityTable
} from '@budgie/contracts';
import { getTableName } from 'drizzle-orm';

export const FINANCIAL_SNAPSHOT_TABLES: ReadonlySet<string> = new Set(
    [
        AccountEntityTable,
        AccountBalanceEntityTable,
        TransactionEntityTable,
        TransactionEntryEntityTable,
        TransactionTagsEntityTable,
        BudgetEntityTable,
        BudgetCategoryLimitEntityTable,
        BudgetSinkingFundEntityTable,
        BudgetPeriodSnapshotEntityTable,
        CategoryEntityTable,
        DefaultCategoryTranslationEntityTable,
        ExchangeRateEntityTable,
        HistoricalExchangeRateEntityTable,
        InstrumentDailyMarketPriceEntityTable,
        RecurringSeriesEntityTable,
        RecurringSeriesTransactionEntityTable,
        DebtEventEntityTable,
        SettingsEntityTable,
        InstrumentEntityTable,
        SyncEntityTable,
        BankIntegrationEntityTable
    ].map(table => getTableName(table))
);
