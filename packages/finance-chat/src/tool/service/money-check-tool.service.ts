import {
    AccountTypeEnum,
    convertToMicroUnits,
    DEFAULT_TRANSACTION_FILTER,
    isBorrowLikeDebtType,
    LIQUID_ACCOUNT_TYPES,
    SpendingKindEnum
} from '@budgie/contracts';
import { endOfMonth } from 'date-fns/endOfMonth';
import { startOfMonth } from 'date-fns/startOfMonth';
import { subMonths } from 'date-fns/subMonths';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Schema from 'effect/Schema';

import { isDefined, isNumber, isPositiveNumber } from '@rnw-community/shared';

import { FinanceChatToolEnum } from '../../engine/enum/finance-chat-tool.enum';
import { makeFinanceToolDefinition } from '../../engine/utils/make-finance-tool-definition.util';
import { FinanceBalanceQuery } from '../../query/service/finance-balance-query.service';
import { FinanceSpendingQuery } from '../../query/service/finance-spending-query.service';
import {
    FINANCE_TOOL_ARGUMENT,
    FINANCE_TOOL_DESCRIPTION,
    FINANCE_TOOL_NOTE,
    FINANCE_TOOL_UNTITLED,
    FINANCE_TOOL_VALUE
} from '../constant/finance-tool-text.constant';
import { PositiveNumberArgumentSchema } from '../constant/positive-number-argument-schema.constant';
import { SAVINGS_ACCOUNT_TYPES } from '../constant/savings-account-types.constant';
import { UNVALUED_ACCOUNTS_RESULT } from '../constant/unvalued-accounts-result.constant';
import { FinanceGroupByEnum } from '../enum/finance-group-by.enum';
import { buildAssetTotals } from '../utils/build-asset-totals.util';
import { formatFinanceDay } from '../utils/format-finance-day.util';
import { sumOwnAccounts } from '../utils/sum-own-accounts.util';

import { FinanceToolContextService } from './finance-tool-context.service';

import type { FinanceToolResultInterface } from '../../engine/interface/finance-tool-result.interface';
import type { BalanceRunwayInterface } from '../../query/interface/balance-runway.interface';
import type { FinanceToolContextInterface } from '../interface/finance-tool-context.interface';

export class MoneyCheckTool extends Context.Service<MoneyCheckTool>()('@budgie/finance-chat/MoneyCheckTool', {
    make: Effect.gen(function* () {
        const balanceQuery = yield* FinanceBalanceQuery;
        const spendingQuery = yield* FinanceSpendingQuery;
        const toolContextService = yield* FinanceToolContextService;
        const paymentTypes = [...LIQUID_ACCOUNT_TYPES, ...SAVINGS_ACCOUNT_TYPES];
        const usualMonths = 3;
        const grownLimit = 3;
        const grownRatio = 1.1;
        const argumentsSchema = Schema.Struct({
            price: Schema.optionalKey(PositiveNumberArgumentSchema.annotate({ description: FINANCE_TOOL_ARGUMENT.PRICE }))
        });

        const formatRatio = (amount: number, perMonth: number): string => (Math.max(amount, 0) / perMonth).toFixed(1);

        const hasActivity = ({ hasEnoughHistory, computation }: BalanceRunwayInterface) =>
            hasEnoughHistory && (computation.income !== 0 || computation.burn !== 0);

        const buildNote = (runway: BalanceRunwayInterface): string | null => {
            if (!hasActivity(runway)) {
                return FINANCE_TOOL_NOTE.RUNWAY_NEEDS_HISTORY;
            }

            return isNumber(runway.computation.runwayMonths) ? null : FINANCE_TOOL_NOTE.INCOME_COVERS_SPENDING;
        };

        const buildHistoryFields = (
            runway: BalanceRunwayInterface,
            savings: number,
            context: FinanceToolContextInterface
        ) => {
            const { burn, income, net, liquid, runwayMonths, runsOutAt } = runway.computation;

            if (!hasActivity(runway)) {
                return [{ key: 'months_money_lasts', value: 'unknown, there is not enough history yet to calculate it' }];
            }

            return [
                {
                    key: 'runway_scope',
                    value: context.isRunwayCryptoIncluded ? FINANCE_TOOL_VALUE.RUNWAY_WITH_CRYPTO : 'active owned bank and cash accounts'
                },
                { key: 'monthly_income', value: context.formatAmount(income) },
                { key: 'monthly_spending', value: context.formatAmount(burn) },
                { key: 'monthly_left_over', value: context.formatAmount(net) },
                ...(isPositiveNumber(income) ? [{ key: 'left_over_share', value: `${Math.round((net / income) * 100)}% of income` }] : []),
                ...(isNumber(runwayMonths)
                    ? [
                          {
                              key: 'months_money_lasts',
                              value: `${isDefined(runsOutAt) ? '' : FINANCE_TOOL_VALUE.MORE_THAN}${formatRatio(runwayMonths, 1)}`
                          }
                      ]
                    : []),
                ...(isDefined(runsOutAt) ? [{ key: 'runs_out', value: formatFinanceDay(runsOutAt) }] : []),
                ...(isPositiveNumber(burn)
                    ? [
                          { key: 'months_without_income', value: formatRatio(liquid + savings, burn) },
                          { key: 'months_without_income_or_savings', value: formatRatio(liquid, burn) }
                      ]
                    : [])
            ];
        };

        const buildPriceFields = (price: number, bankAndCash: number, savings: number, context: FinanceToolContextInterface) => {
            const left = bankAndCash - price;
            const missing = -left - savings;
            const amounts = [
                { key: 'price', value: context.formatPlanAmount(price) },
                { key: 'in_bank_and_cash', value: context.formatPlanAmount(bankAndCash) },
                { key: 'in_savings', value: context.formatPlanAmount(savings) }
            ];

            if (left >= 0) {
                return [
                    ...amounts,
                    { key: 'covered_before_bills', value: 'yes, from bank and cash' },
                    { key: 'bank_and_cash_after', value: context.formatPlanAmount(left) }
                ];
            }

            return [
                ...amounts,
                { key: 'covered_before_bills', value: isPositiveNumber(missing) ? 'no' : 'only by using savings' },
                { key: 'short_in_bank_and_cash', value: context.formatPlanAmount(-left) },
                isPositiveNumber(missing)
                    ? { key: 'still_missing', value: context.formatPlanAmount(missing) }
                    : { key: 'savings_after', value: context.formatPlanAmount(savings + left) }
            ];
        };

        const loadGrownCategories = Effect.fnUntraced(function* (context: FinanceToolContextInterface) {
            const lastMonth = startOfMonth(subMonths(context.now, 1));
            const tracked = yield* Effect.forEach(
                Array.from({ length: usualMonths + 1 }, (_, index) => subMonths(lastMonth, index)),
                month => spendingQuery.checkedTotals(
                    { ...DEFAULT_TRANSACTION_FILTER, date: { from: month, to: endOfMonth(month) } },
                    context.instrumentId
                ),
                { concurrency: 'unbounded' }
            );

            if (tracked.some(month => !month.expenseComplete)) {
                return null;
            }

            if (tracked.some(({ income, expense }) => income === 0 && expense === 0)) {
                return [];
            }

            const loadRange = (from: Date, to: Date) =>
                spendingQuery.byCategory(
                    SpendingKindEnum.EXPENSE,
                    { ...DEFAULT_TRANSACTION_FILTER, date: { from, to } },
                    context.instrumentId,
                    context.language
                );
            const [recent, before] = yield* Effect.all(
                [
                    loadRange(lastMonth, endOfMonth(lastMonth)),
                    loadRange(subMonths(lastMonth, usualMonths), endOfMonth(subMonths(lastMonth, 1)))
                ],
                { concurrency: 'unbounded' }
            );
            const usualByCategory = new Map(before.map(group => [group.id, group.amount / usualMonths]));

            return recent
                .map(group => ({ title: group.title, amount: group.amount, usual: usualByCategory.get(group.id) ?? 0 }))
                .filter(({ amount, usual }) => isPositiveNumber(usual) && amount > usual * grownRatio)
                .sort((first, second) => second.amount - second.usual - (first.amount - first.usual))
                .slice(0, grownLimit);
        });

        return makeFinanceToolDefinition(
            FinanceChatToolEnum.MONEY_CHECK,
            FINANCE_TOOL_DESCRIPTION[FinanceChatToolEnum.MONEY_CHECK],
            argumentsSchema,
            Effect.fn('MoneyCheckTool.run')(function* (args: typeof argumentsSchema.Type) {
                const context = yield* toolContextService.load();
                const accounts = yield* balanceQuery.accounts(context.instrumentId);
                const activeAccounts = accounts.filter(account => account.isActive && !account.isSharedByOther);
                const relevantAccounts = isDefined(args.price)
                    ? activeAccounts.filter(account => paymentTypes.includes(account.type))
                    : accounts.filter(account => !account.isSharedByOther && (account.includeInNetWorth || account.isActive));

                const missingRate = relevantAccounts.some(
                    account => !account.isValued && (account.balance !== 0 || isPositiveNumber(account.debtOutstanding?.amount))
                );

                if (missingRate) {
                    return UNVALUED_ACCOUNTS_RESULT;
                }

                const savings = sumOwnAccounts(activeAccounts, SAVINGS_ACCOUNT_TYPES);
                const bankAndCash = sumOwnAccounts(activeAccounts, LIQUID_ACCOUNT_TYPES);

                if (isDefined(args.price)) {
                    return {
                        summary: buildPriceFields(convertToMicroUnits(args.price), bankAndCash, savings, context),
                        rows: [],
                        resolvedPeriod: null,
                        periods: [],
                        resolvedNames: [],
                        note: FINANCE_TOOL_NOTE.BALANCES_ONLY,
                        visual: null
                    };
                }

                const [netWorth, runway, grownCategories] = yield* Effect.all(
                    [
                        balanceQuery.netWorth(context.instrumentId),
                        balanceQuery.runway(context.instrumentId, context.isRunwayCryptoIncluded),
                        loadGrownCategories(context)
                    ],
                    { concurrency: 'unbounded' }
                );

                if (!runway.isValued || !isDefined(grownCategories)) {
                    return UNVALUED_ACCOUNTS_RESULT;
                }

                const owed = activeAccounts
                    .filter(account => account.type === AccountTypeEnum.DEBT && account.isValued && isBorrowLikeDebtType(account.debtType))
                    .reduce((sum, account) => sum + (account.debtOutstanding?.convertedAmount ?? 0), 0);
                const result: FinanceToolResultInterface = {
                    summary: [
                        { key: 'net_worth', value: context.formatAmount(netWorth) },
                        ...buildAssetTotals(accounts, context),
                        ...(isPositiveNumber(owed)
                            ? [
                                  { key: 'debts_owed', value: context.formatAmount(owed) },
                                  { key: 'left_if_debts_paid', value: context.formatAmount(bankAndCash + savings - owed) }
                              ]
                            : []),
                        ...buildHistoryFields(runway, savings, context)
                    ],
                    rows: grownCategories.map(({ title, amount, usual }) => [
                        { key: 'grew', value: title ?? FINANCE_TOOL_UNTITLED[FinanceGroupByEnum.CATEGORY][context.language] },
                        { key: 'last_month', value: context.formatAmount(amount) },
                        { key: 'previous_three_month_average', value: context.formatAmount(usual) },
                        { key: 'more', value: context.formatAmount(amount - usual) }
                    ]),
                    resolvedPeriod: null,
                    periods: [],
                    resolvedNames: [],
                    note: buildNote(runway),
                    visual: null
                };

                return result;
            })
        );
    })
}) {
    static readonly layer = Layer.effect(MoneyCheckTool, MoneyCheckTool.make).pipe(Layer.provide(FinanceToolContextService.layer));
}
