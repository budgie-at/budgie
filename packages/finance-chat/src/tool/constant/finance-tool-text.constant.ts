import { LanguageEnum } from '@budgie/contracts';

import { FinanceChatToolEnum } from '../../engine/enum/finance-chat-tool.enum';
import { FinanceGroupByEnum } from '../enum/finance-group-by.enum';

export const FINANCE_TOOL_DESCRIPTION = {
    [FinanceChatToolEnum.SPENDING_SUMMARY]:
        'Total and breakdown of spending or income for a period. Use it for how much was spent or earned, where the money goes, on what, at which shop, with which account or tag.',
    [FinanceChatToolEnum.COMPARE_PERIODS]: 'Compare spending between two periods and show the categories that changed the most.',
    [FinanceChatToolEnum.FIND_TRANSACTIONS]:
        'Search payments and transactions by a shop or merchant name, such as Netflix or Starbucks. Use it to find or list the payments to one named shop and to see when one was last paid. Amounts are per transaction and refunds appear as their own rows.',
    [FinanceChatToolEnum.BUDGET_STATUS]:
        'The budget and each of its category limits: limit, spent, left and a verdict, plus how much can be spent per day. Use it for every question about a budget, being on track, or how much is left to spend in total or in a category.',
    [FinanceChatToolEnum.RECURRING_CHARGES]:
        'All active subscriptions and recurring bills with their monthly cost, and the bills due in the next 14 days. Use it for subscriptions, bills and upcoming payments, not to find payments to one named shop.',
    [FinanceChatToolEnum.ACCOUNT_BALANCES]:
        'The balance of each account and each debt, net worth according to the user’s settings, and active owned balances in crypto, stocks, savings, bank and cash. Use it for how much money the user has or still owes.',
    [FinanceChatToolEnum.MONEY_CHECK]:
        'The whole financial picture: net worth, savings, debts, monthly income, spending and what is left over, how long the money lasts, with and without income, and categories where spending grew. Use for job loss, debts, unusual spending and health checks. With a price, only compare current balances before bills, never recommend a purchase.',
    [FinanceChatToolEnum.SPENDING_TREND]:
        'Recorded spending, income and money left for up to 6 calendar months, including entries dated later this month. The average and peak cover completed months only. Use it for by month, trends, averages, the share of income saved and charts over time.',
    [FinanceChatToolEnum.SAVINGS_PLAN]:
        'When a savings target is reached, or how much to save each month to reach it in time. Use it only when the user names a target amount.'
} as const satisfies Record<FinanceChatToolEnum, string>;

export const FINANCE_TOOL_ARGUMENT = {
    GROUP_BY: 'How to group the amounts. Default CATEGORY.',
    KIND: 'EXPENSE for spending, INCOME for earnings. Default EXPENSE.',
    SPENDING_FILTER:
        'Optional name of one category, tag, account or shop the user named. Leave it out for all spending, top or biggest expenses and where the money goes.',
    COMPARE_FILTER: 'Optional name of one category, tag or account the user named. Leave it out to compare all spending.',
    QUERY: 'A word from the transaction title, such as a shop name.',
    LIMIT: 'How many transactions to return, 1 to 8. Default 5.',
    BUDGET: 'Optional name of a budget or a category the user named. Leave it out for the whole main budget; monthly or this month is not a name.',
    PRICE: 'Price of the thing the user wants to buy. Leave it out unless the user wrote a price.',
    TREND_FILTER: 'Optional name of one category, tag or account the user named. Leave it out for all spending.',
    TARGET: 'The total amount the user wants to have saved.',
    MONTHLY: 'Amount saved per month, only if the user wrote one.',
    MONTHS: 'In how many months the target should be reached, only if the user wrote a whole number of months.'
} as const;

export const FINANCE_TOOL_NOTE = {
    UNMATCHED_FILTER: 'FILTER_NOT_FOUND',
    AMBIGUOUS_NAME: 'AMBIGUOUS_FILTER_ASK_USER',
    NO_DATA: 'NO_MATCHING_TRANSACTIONS',
    PREVIOUS_PERIOD_TRUNCATED: 'PREVIOUS_PERIOD_TRUNCATED_TO_MATCH_CURRENT',
    MORE_MATCHES: 'MORE_TRANSACTIONS_AVAILABLE',
    NO_BUDGET: 'NO_BUDGET_CONFIGURED',
    UNMATCHED_BUDGET: 'BUDGET_OR_CATEGORY_NOT_FOUND',
    NO_RECURRING: 'NO_ACTIVE_RECURRING_EXPENSES',
    MISSING_MONTHLY_RATES: 'MISSING_MONTHLY_EXCHANGE_RATES',
    NO_ACCOUNTS: 'NO_ACCOUNTS_FOUND',
    BALANCES_ONLY: 'ACTIVE_OWN_BALANCES_BEFORE_BILLS_OR_OTHER_COMMITMENTS',
    RUNWAY_NEEDS_HISTORY: 'INSUFFICIENT_HISTORY_FOR_RUNWAY',
    INCOME_COVERS_SPENDING: 'INCOME_COVERS_SPENDING_SO_MONEY_GROWS_WHILE_INCOME_CONTINUES',
    ASSUMES_SAVING_SURPLUS: 'ASSUMES_ALL_TYPICAL_MONTHLY_SURPLUS_IS_SAVED',
    NOTHING_LEFT_TO_SAVE: 'NOTHING_LEFT_OVER_PER_MONTH_SO_NO_DATE_CAN_BE_GIVEN',
    AVERAGED_BILLS: 'AVERAGED_FROM_PAST_PAYMENTS'
} as const;

export const FINANCE_TOOL_VALUE = {
    BUDGET_OVER: 'already over the limit',
    CHANGE_SAME: 'same as previous',
    CHANGE_LESS: 'less than previous',
    CHANGE_MORE: 'more than previous',
    NO_PERCENT: 'n/a',
    TARGET_REACHED: 'nothing, the target is already reached',
    OVER_CENTURY: 'more than 100 years',
    RUNWAY_WITH_CRYPTO: 'active owned bank, cash and crypto accounts',
    MORE_THAN: 'more than ',
    YES: 'yes'
} as const;

export const FINANCE_TOOL_UNTITLED = {
    [FinanceGroupByEnum.CATEGORY]: {
        [LanguageEnum.EN]: 'Uncategorized',
        [LanguageEnum.DE]: 'Ohne Kategorie',
        [LanguageEnum.UK]: 'Без категорії',
        [LanguageEnum.FR]: 'Sans catégorie',
        [LanguageEnum.ES]: 'Sin categoría'
    },
    [FinanceGroupByEnum.MERCHANT]: {
        [LanguageEnum.EN]: 'Unknown merchant',
        [LanguageEnum.DE]: 'Unbekannter Händler',
        [LanguageEnum.UK]: 'Невідомий продавець',
        [LanguageEnum.FR]: 'Commerçant inconnu',
        [LanguageEnum.ES]: 'Comercio desconocido'
    },
    [FinanceGroupByEnum.ACCOUNT]: {
        [LanguageEnum.EN]: 'No account',
        [LanguageEnum.DE]: 'Ohne Konto',
        [LanguageEnum.UK]: 'Без рахунку',
        [LanguageEnum.FR]: 'Sans compte',
        [LanguageEnum.ES]: 'Sin cuenta'
    },
    [FinanceGroupByEnum.TAG]: {
        [LanguageEnum.EN]: 'Untagged',
        [LanguageEnum.DE]: 'Ohne Tag',
        [LanguageEnum.UK]: 'Без мітки',
        [LanguageEnum.FR]: 'Sans étiquette',
        [LanguageEnum.ES]: 'Sin etiqueta'
    }
} as const satisfies Record<FinanceGroupByEnum, Record<LanguageEnum, string>>;

export const FINANCE_TOOL_ACCOUNT_FLAG = {
    INACTIVE: 'inactive',
    EXCLUDED_FROM_NET_WORTH: 'not in net worth',
    SHARED: 'shared by another person',
    NOT_VALUED: 'not valued in the base currency'
} as const;

export const FINANCE_TOOL_PERIOD_VERSUS = ' vs ';
export const FINANCE_TOOL_FLAG_SEPARATOR = ', ';
export const FINANCE_TOOL_CANDIDATE_FORMAT = { OPEN: ' (', CLOSE: ')' } as const;
