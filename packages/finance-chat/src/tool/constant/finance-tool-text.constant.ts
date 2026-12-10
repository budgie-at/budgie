import { FinanceChatToolEnum } from '../../engine/enum/finance-chat-tool.enum';
import { FinanceGroupByEnum } from '../enum/finance-group-by.enum';

export const FINANCE_TOOL_DESCRIPTION = {
    [FinanceChatToolEnum.SPENDING_SUMMARY]:
        'Total and breakdown of spending or income for a period. Use it for how much was spent or earned, where the money goes, on what, at which shop, with which account or tag.',
    [FinanceChatToolEnum.COMPARE_PERIODS]: 'Compare spending between two periods and show the categories that changed the most.',
    [FinanceChatToolEnum.FIND_TRANSACTIONS]:
        'Search payments and transactions by a shop or merchant name, such as Netflix or Starbucks. Use it to find or list the payments to one named shop and to see when one was last paid. Amounts are per transaction and refunds appear as their own rows.',
    [FinanceChatToolEnum.BUDGET_STATUS]:
        'Show how a budget is doing: limit, spent, left, how much can be spent per day and days left. Use it for how much is left to spend, how much can be spent per day and budget progress.',
    [FinanceChatToolEnum.RECURRING_CHARGES]:
        'List all active subscriptions and recurring bills with their monthly total. Use it for which subscriptions or bills the user has and what they cost, not to find payments to one named shop.',
    [FinanceChatToolEnum.ACCOUNT_BALANCES]: 'Show the balance of each account and the total net worth.',
    [FinanceChatToolEnum.NET_WORTH_AND_RUNWAY]:
        'Show net worth and how many months the money lasts at the current spending. Use it for how long the money will last, runway and savings.',
    [FinanceChatToolEnum.DESCRIBE_THEME]:
        'Show the current app theme: its name, light or dark mode, main colors, corner roundness, spacing and text size. Use it when the user asks how the app looks or which colors it uses.',
    [FinanceChatToolEnum.UPDATE_THEME]:
        'Change how the app looks: pick a built-in theme, set the accent color, background or text color, corner roundness, spacing or text size. Use it when the user asks to change the theme, the colors or the style. It applies at once.'
} as const satisfies Record<FinanceChatToolEnum, string>;

export const FINANCE_TOOL_ARGUMENT = {
    GROUP_BY: 'How to group the amounts. Default CATEGORY.',
    KIND: 'EXPENSE for spending, INCOME for earnings. Default EXPENSE.',
    SPENDING_FILTER:
        'Optional name of one category, tag, account or shop the user named. Leave it out for all spending, top or biggest expenses and where the money goes.',
    COMPARE_FILTER: 'Optional name of one category, tag or account the user named. Leave it out to compare all spending.',
    QUERY: 'A word from the transaction title, such as a shop name.',
    LIMIT: 'How many transactions to return, 1 to 8. Default 5.',
    BUDGET: 'Optional name of a budget the user named. Leave it out for the main budget; monthly or this month is not a name.',
    THEME_PRESET: 'Built-in theme. DEFAULT_DARK is dark mode, DEFAULT_LIGHT is light mode, DEFAULT_SYSTEM follows the phone.',
    THEME_ACCENT: 'Main color of the app, a hex code or a color name, such as #2b7fff or teal.',
    THEME_BACKGROUND: 'Screen background color, a hex code or a color name.',
    THEME_TEXT: 'Main text color, a hex code or a color name.',
    THEME_POSITIVE: 'Color for income and gains, a hex code or a color name.',
    THEME_NEGATIVE: 'Color for expenses and losses, a hex code or a color name.',
    THEME_WARNING: 'Color for warnings, a hex code or a color name.',
    THEME_RADIUS: 'Roundness of corners. SHARP, DEFAULT or ROUND.',
    THEME_DENSITY: 'Spacing between elements. COMPACT, DEFAULT or COMFORTABLE.',
    THEME_TEXT_SIZE: 'Size of the text. SMALL, DEFAULT or LARGE.'
} as const;

export const FINANCE_TOOL_NOTE = {
    UNMATCHED_FILTER: 'FILTER_NOT_FOUND',
    AMBIGUOUS_NAME: 'AMBIGUOUS_FILTER_ASK_USER',
    NO_DATA: 'NO_MATCHING_TRANSACTIONS',
    PREVIOUS_PERIOD_TRUNCATED: 'PREVIOUS_PERIOD_TRUNCATED_TO_MATCH_CURRENT',
    MORE_MATCHES: 'MORE_TRANSACTIONS_AVAILABLE',
    NO_BUDGET: 'NO_BUDGET_CONFIGURED',
    UNMATCHED_BUDGET: 'BUDGET_NAME_NOT_FOUND_SHOWING_MAIN',
    NO_RECURRING: 'NO_ACTIVE_RECURRING_EXPENSES',
    NO_ACCOUNTS: 'NO_ACCOUNTS_FOUND',
    RUNWAY_NEEDS_HISTORY: 'INSUFFICIENT_HISTORY_FOR_RUNWAY',
    RUNWAY_NOT_FINITE: 'INCOME_COVERS_SPENDING_INFINITE_RUNWAY',
    AVERAGED_BILLS: 'AVERAGED_FROM_PAST_PAYMENTS',
    NO_THEME_CHANGE: 'NO_THEME_CHANGE_REQUESTED',
    INVALID_COLOR: 'COLOR_NOT_RECOGNIZED_ASK_FOR_HEX_OR_NAME',
    THEME_UNREADABLE: 'THEME_NOT_APPLIED_TEXT_WOULD_BE_UNREADABLE'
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
