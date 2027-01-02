import { convertToMicroUnits } from '@budgie/contracts';
import {
    FinanceChatToolEnum,
    FinanceChatVisualKindEnum,
    FinanceGroupByEnum,
    FinancePeriodSchema,
    FinanceToolRejectionEnum
} from '@budgie/finance-chat';
import { millisecondsInDay } from 'date-fns/constants';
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

const field = (key: string, value: string, cents: boolean): Record<string, string | number> => {
    if (textFields.has(key)) {
        return { [key]: value };
    }
    const price = /^(-?)[^\d.,\s]+([\d,]+)(\.\d\d)?(?: (less|more) than previous)?$/u.exec(value);
    if (isDefined(price) && (!cents || isDefined(price.at(3)))) {
        const amount = Number(price[2].replaceAll(',', '') + (price.at(3)?.slice(1) ?? '00'));

        return { [`${key}_minor`]: price[1] === '-' || price[4] === 'less' ? -amount : amount };
    }
    const quantity = /^(-?[\d,]+(?:\.\d{1,6})?) (\S+)$/u.exec(value);
    if (isDefined(quantity) && (key === 'balance' || key === 'amount')) {
        return { [`${key}_micro`]: convertToMicroUnits(Number(quantity[1].replaceAll(',', ''))), unit: quantity[2] };
    }

    return key === 'change' && value === 'same as previous' ? { change_minor: 0 } : { [key]: value };
};

const fields = (list: FinanceToolResultInterface['summary'], cents: boolean) => {
    const facts: Record<string, string | number> = {};

    for (const { key, value } of list) {
        Object.assign(facts, field(key, value, cents));
    }

    return facts;
};

const toolNames = new Map<string, FinanceChatToolEnum>(Object.values(FinanceChatToolEnum).map(tool => [tool, tool]));

const invalidArguments = (observation: FinanceToolObservationInterface) => {
    const input = 'arguments' in observation.input ? observation.input.arguments : null;
    const tool = toolNames.get(observation.tool);
    const valid = Schema.is(FinancePeriodSchema);
    const periods = tool === FinanceChatToolEnum.COMPARE_PERIODS ? ['period', 'previousPeriod'] : ['period'];
    const hasPeriod =
        tool === FinanceChatToolEnum.SPENDING_SUMMARY ||
        tool === FinanceChatToolEnum.COMPARE_PERIODS ||
        tool === FinanceChatToolEnum.FIND_TRANSACTIONS;

    return hasPeriod && isRecord(input) && periods.some(key => !valid(input[key]))
        ? 'INVALID_PERIOD'
        : FinanceToolRejectionEnum.INVALID_ARGUMENTS;
};

const spendingGroup = (input: unknown, result: FinanceToolResultInterface) => {
    const requested = isRecord(input) ? input['groupBy'] : null;
    const resolved = result.summary.find(item => item.key === 'group_by')?.value;

    if (
        requested === FinanceGroupByEnum.MERCHANT &&
        isRecord(input) &&
        isString(input['filter']) &&
        !isDefined(resolved) &&
        result.summary.some(item => item.key === 'total')
    ) {
        return FinanceGroupByEnum.CATEGORY;
    }

    return result.spendingScope?.groupBy ?? resolved ?? requested ?? FinanceGroupByEnum.CATEGORY;
};

const aggregation = (observation: FinanceToolObservationInterface, result: FinanceToolResultInterface) => {
    const input = 'arguments' in observation.input ? observation.input.arguments : null;
    const tool = toolNames.get(observation.tool);
    if (tool === FinanceChatToolEnum.FIND_TRANSACTIONS) {
        return isRecord(input) && input['largest'] === true ? 'LARGEST' : 'SEARCH';
    }
    if (tool === FinanceChatToolEnum.MONEY_CHECK) {
        return isRecord(input) && isDefined(input['price']) ? 'PURCHASE' : 'RUNWAY';
    }
    if (tool === FinanceChatToolEnum.SPENDING_SUMMARY) {
        return spendingGroup(input, result);
    }
    if (tool === FinanceChatToolEnum.ACCOUNT_BALANCES) {
        return 'NET_WORTH';
    }

    return tool === FinanceChatToolEnum.SPENDING_TREND ? 'MONTH' : observation.tool;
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
    const cents =
        household.showCents ||
        toolNames.get(tool) === FinanceChatToolEnum.SAVINGS_PLAN ||
        result.summary.some(item => item.key === 'price');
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
        ...(toolNames.get(tool) === FinanceChatToolEnum.ACCOUNT_BALANCES && {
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

const runwayCalendar = (clock: Date) => {
    const changes = [];
    const daysInLeapYear = 366;
    const fiveYears = 5 * daysInLeapYear;
    let previous = 0;

    for (let dayIndex = 0; dayIndex <= fiveYears; dayIndex += 1) {
        const midnight = new Date(clock.getFullYear(), clock.getMonth(), clock.getDate() + dayIndex);
        const elapsed = midnight.getTime() - clock.getTime();
        if (dayIndex === 0 || elapsed - previous !== millisecondsInDay) {
            changes.push({ day: dayIndex, elapsed });
        }
        previous = elapsed;
    }

    return changes;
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
            household:
                toolNames.get(tool) === FinanceChatToolEnum.MONEY_CHECK &&
                !('arguments' in input && isRecord(input.arguments) && isDefined(input.arguments['price']))
                    ? { ...household, runwayCalendar: runwayCalendar(clock) }
                    : household
        },
        expected: project(observation, household)
    };
};
