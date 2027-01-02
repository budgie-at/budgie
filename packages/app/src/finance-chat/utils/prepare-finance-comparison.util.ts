import { convertToMicroUnits } from '@budgie/contracts';
import {
    FinanceChatToolEnum,
    FinanceChatVisualKindEnum,
    FinanceGroupByEnum,
    FinancePeriodSchema,
    FinanceToolRejectionEnum
} from '@budgie/finance-chat';
import { format } from 'date-fns/format';
import * as Schema from 'effect/Schema';

import { isDefined, isRecord, isString } from '@rnw-community/shared';

import type { FinanceHousehold } from '../interface/finance-household.type';
import type { FinanceToolObservationInterface, FinanceToolResultInterface } from '@budgie/finance-chat';

const errors = new Set([
    'FILTER_NOT_FOUND',
    'AMBIGUOUS_FILTER_ASK_USER',
    'NO_BUDGET_CONFIGURED',
    'BUDGET_OR_CATEGORY_NOT_FOUND',
    'CANNOT_CALCULATE_WITH_MISSING_EXCHANGE_RATES'
]);
const textFields = new Set(['name', 'title', 'category', 'candidate', 'grew']);
const day = (date: Date | null) => (isDefined(date) ? format(date, 'yyyy-MM-dd') : null);

const fields = (list: FinanceToolResultInterface['summary'], cents: boolean) => {
    const facts: Record<string, string | number> = {};

    for (const { key, value } of list) {
        const price = /^(-?)[^\d.,\s]+([\d,]+)(\.\d\d)?(?: (less|more) than previous)?$/u.exec(value);
        const quantity = /^(-?[\d,]+(?:\.\d{1,6})?) (\S+)$/u.exec(value);

        if (textFields.has(key)) {
            facts[key] = value;
        } else if (isDefined(price) && (!cents || isDefined(price[3]))) {
            const amount = Number(price[2].replaceAll(',', '') + (price[3]?.slice(1) ?? '00'));

            facts[`${key}_minor`] = price[1] === '-' || price[4] === 'less' ? -amount : amount;
        } else if (key === 'change' && value === 'same as previous') {
            facts['change_minor'] = 0;
        } else if (isDefined(quantity) && (key === 'balance' || key === 'amount')) {
            facts[`${key}_micro`] = convertToMicroUnits(Number(quantity[1].replaceAll(',', '')));
            facts['unit'] = quantity[2];
        } else {
            facts[key] = value;
        }
    }

    return facts;
};

const invalidArguments = (observation: FinanceToolObservationInterface) => {
    const input = 'arguments' in observation.input ? observation.input.arguments : null;
    const valid = Schema.is(FinancePeriodSchema);
    const periods = observation.tool === FinanceChatToolEnum.COMPARE_PERIODS ? ['period', 'previousPeriod'] : ['period'];
    const hasPeriod =
        observation.tool === FinanceChatToolEnum.SPENDING_SUMMARY ||
        observation.tool === FinanceChatToolEnum.COMPARE_PERIODS ||
        observation.tool === FinanceChatToolEnum.FIND_TRANSACTIONS;

    return hasPeriod && isRecord(input) && periods.some(key => !valid(input[key]))
        ? 'INVALID_PERIOD'
        : FinanceToolRejectionEnum.INVALID_ARGUMENTS;
};

const aggregation = (observation: FinanceToolObservationInterface, result: FinanceToolResultInterface) => {
    if (observation.tool === FinanceChatToolEnum.ACCOUNT_BALANCES) {
        return 'NET_WORTH';
    }
    const input = 'arguments' in observation.input ? observation.input.arguments : null;
    if (observation.tool === FinanceChatToolEnum.FIND_TRANSACTIONS) {
        return isRecord(input) && input['largest'] === true ? 'LARGEST' : 'SEARCH';
    }
    if (observation.tool === FinanceChatToolEnum.MONEY_CHECK) {
        return isRecord(input) && isDefined(input['price']) ? 'PURCHASE' : 'RUNWAY';
    }
    if (observation.tool === FinanceChatToolEnum.SPENDING_TREND) {
        return 'MONTH';
    }
    if (observation.tool !== FinanceChatToolEnum.SPENDING_SUMMARY) {
        return observation.tool;
    }
    const requested = isRecord(input) ? input['groupBy'] : null;
    const resolved = result.summary.find(item => item.key === 'group_by')?.value;

    if (
        requested === FinanceGroupByEnum.MERCHANT &&
        isRecord(input) &&
        isString(input['filter']) &&
        !isDefined(resolved) &&
        isDefined(result.visual)
    ) {
        return FinanceGroupByEnum.CATEGORY;
    }
    return result.spendingScope?.groupBy ?? resolved ?? requested ?? FinanceGroupByEnum.CATEGORY;
};

const scope = (result: FinanceToolResultInterface) => {
    const { spendingScope, insightScope } = result;

    if (isDefined(spendingScope)) {
        const { categoryId, accountId, tagId } = spendingScope;

        return {
            spendingScope: {
                ...spendingScope,
                categoryId: isDefined(categoryId) ? `c${categoryId}` : null,
                accountId: isDefined(accountId) ? `a${accountId}` : null,
                tagId: isDefined(tagId) ? `t${tagId}` : null
            }
        };
    }

    return isDefined(insightScope) ? { insightScope } : {};
};

const project = (observation: FinanceToolObservationInterface, household: FinanceHousehold): Record<string, unknown> => {
    const { tool, result, clock } = observation;

    if (isString(result)) {
        return {
            tool,
            rejection: result,
            ...(result === FinanceToolRejectionEnum.INVALID_ARGUMENTS && { error: invalidArguments(observation) })
        };
    }

    const { visual, note, budgetPace, insightText, topCategoryShare } = result;
    const cents = household.showCents || tool === FinanceChatToolEnum.SAVINGS_PLAN || result.summary.some(item => item.key === 'price');
    const chart =
        visual?.kind === FinanceChatVisualKindEnum.AMOUNTS
            ? {
                  ...visual,
                  rows: visual.rows.map(row => ({ ...row, ...(isDefined(row.dueDate) && { dueDate: day(row.dueDate) }) }))
              }
            : visual;

    return {
        tool,
        currency: household.currency,
        asOf: day(clock),
        aggregation: aggregation(observation, result),
        ...(tool === FinanceChatToolEnum.ACCOUNT_BALANCES && {
            accounts: household.accounts.filter(account => account.owned && account.in_net_worth).map(account => account.key)
        }),
        ...fields(result.summary, cents),
        rows: result.rows.map(row => fields(row, cents)),
        ...scope(result),
        names: result.resolvedNames,
        resolvedPeriod: result.resolvedPeriod,
        periods: result.periods.map(period => [day(period.from), day(period.to)]),
        ...(isDefined(note) && { [errors.has(note) ? 'error' : 'note']: note }),
        ...(isDefined(budgetPace) && { pace: budgetPace }),
        ...(isDefined(insightText) && { insightText }),
        ...(isDefined(chart) && { visual: chart }),
        ...(isDefined(topCategoryShare) && { topCategoryShare })
    };
};

export const prepareFinanceComparison = (observation: FinanceToolObservationInterface, household: FinanceHousehold) => {
    const { tool, input, question, baseCurrency, baseCurrencySymbol, clock, insight, direct } = observation;

    return {
        request: {
            action: { tool, ...input },
            context: {
                question,
                baseCurrency,
                baseCurrencySymbol: baseCurrencySymbol ?? null,
                clock: format(clock, "yyyy-MM-dd'T'HH:mm:ss.SSSxxx"),
                insight,
                direct
            },
            household
        },
        expected: project(observation, household)
    };
};
