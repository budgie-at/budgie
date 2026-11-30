/* oxlint-disable lingui/no-unlocalized-strings -- Model-facing tool text, never shown to users */
import { FinanceChatToolEnum } from '@budgie/ai';

import { FinanceGroupByEnum } from '../enum/finance-group-by.enum';

export const FINANCE_TOOL_DESCRIPTION = {
    [FinanceChatToolEnum.SPENDING_SUMMARY]:
        'Total and breakdown of spending or income for a period. Use it for how much was spent or earned, where the money goes, on what, at which shop, with which account or tag.',
    [FinanceChatToolEnum.COMPARE_PERIODS]: 'Compare spending between two periods and show the categories that changed the most.',
    [FinanceChatToolEnum.FIND_TRANSACTIONS]:
        'Search payments and transactions by a shop or merchant name, such as Netflix or Starbucks. Use it to find or list the payments to one named shop and to see when one was last paid.',
    [FinanceChatToolEnum.BUDGET_STATUS]:
        'Show how a budget is doing: limit, spent, left, how much can be spent per day and days left. Use it for how much is left to spend, how much can be spent per day and budget progress.',
    [FinanceChatToolEnum.RECURRING_CHARGES]:
        'List all active subscriptions and recurring bills with their monthly total. Use it for which subscriptions or bills the user has and what they cost, not to find payments to one named shop.',
    [FinanceChatToolEnum.ACCOUNT_BALANCES]: 'Show the balance of each account and the total net worth.',
    [FinanceChatToolEnum.NET_WORTH_AND_RUNWAY]:
        'Show net worth and how many months the money lasts at the current spending. Use it for how long the money will last, runway and savings.'
} as const satisfies Record<FinanceChatToolEnum, string>;

export const FINANCE_TOOL_ARGUMENT = {
    GROUP_BY: 'How to group the amounts. Default CATEGORY.',
    KIND: 'EXPENSE for spending, INCOME for earnings. Default EXPENSE.',
    SPENDING_FILTER:
        'Optional name of one category, tag, account or shop the user named. Leave it out for all spending, top or biggest expenses and where the money goes.',
    COMPARE_FILTER: 'Optional name of one category, tag or account the user named. Leave it out to compare all spending.',
    QUERY: 'A word from the transaction title, such as a shop name.',
    LIMIT: 'How many transactions to return, 1 to 8. Default 5.',
    BUDGET: 'Optional name of a budget the user named. Leave it out for the main budget; monthly or this month is not a name.'
} as const;

export const FINANCE_TOOL_NOTE = {
    UNMATCHED_FILTER: 'The filter matched nothing, so these figures cover everything, grouped as requested.',
    AMBIGUOUS_NAME: 'Several items match that name. Ask the user which one they mean.',
    NO_DATA: 'Nothing was found for this request.',
    PREVIOUS_PERIOD_TRUNCATED: 'The current period is not over yet, so the previous period was cut at the same day of the period.',
    MORE_MATCHES: 'More transactions match. Narrow the period or the word.',
    NO_BUDGET: 'The user has no budget yet. It can be set up in the app.',
    UNMATCHED_BUDGET: 'No budget has that name, so this is the main budget.',
    NO_RECURRING: 'There are no active recurring expenses.',
    NO_ACCOUNTS: 'There are no accounts.',
    RUNWAY_NEEDS_HISTORY: 'There is not enough history to estimate the runway.',
    RUNWAY_NOT_FINITE: 'Income covers spending, so the money does not run out.',
    AVERAGED_BILLS: 'Some bills are averages of past payments.'
} as const;

export const FINANCE_TOOL_UNTITLED = {
    [FinanceGroupByEnum.CATEGORY]: 'Uncategorized',
    [FinanceGroupByEnum.MERCHANT]: 'Unknown merchant',
    [FinanceGroupByEnum.ACCOUNT]: 'No account',
    [FinanceGroupByEnum.TAG]: 'Untagged'
} as const satisfies Record<FinanceGroupByEnum, string>;

export const FINANCE_TOOL_ACCOUNT_FLAG = {
    INACTIVE: 'inactive',
    EXCLUDED_FROM_NET_WORTH: 'not in net worth',
    SHARED: 'shared by another person',
    NOT_VALUED: 'not valued in the base currency'
} as const;

export const FINANCE_TOOL_PERIOD_VERSUS = ' vs ';
export const FINANCE_TOOL_FLAG_SEPARATOR = ', ';
export const FINANCE_TOOL_CANDIDATE_FORMAT = { OPEN: ' (', CLOSE: ')' } as const;
