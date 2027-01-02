import { convertToMicroUnits } from '@budgie/contracts';
import {
    FINANCE_INSIGHT_FACTS,
    FinanceChatToolEnum,
    FinanceChatVisualKindEnum,
    FinancePeriodSchema,
    FinanceToolRejectionEnum,
    getFinanceCurrencyUnits
} from '@budgie/finance-chat';
import { millisecondsInDay } from 'date-fns/constants';
import { format } from 'date-fns/format';
import * as Schema from 'effect/Schema';

import { isDefined, isRecord, isString } from '@rnw-community/shared';

import { isFinanceChatTool } from '../type-guard/is-finance-chat-tool.type-guard';

import type { FinanceHousehold } from '../interface/finance-household.type';
import type {
    FinanceChatVisual,
    FinanceChatVisualAmountInterface,
    FinanceToolObservationInterface,
    FinanceToolResultInterface
} from '@budgie/finance-chat';

const errors = new Set([
    'FILTER_NOT_FOUND',
    'AMBIGUOUS_FILTER_ASK_USER',
    'NO_BUDGET_CONFIGURED',
    'BUDGET_OR_CATEGORY_NOT_FOUND',
    'CANNOT_CALCULATE_WITH_MISSING_EXCHANGE_RATES'
]);
const textFields = new Set(['name', 'title', 'category', 'candidate', 'grew']);
const day = (date: Date | null) => (isDefined(date) ? format(date, 'yyyy-MM-dd') : null);

const field = (key: string, value: string, cents: boolean, symbols: readonly string[]): Record<string, string | number> => {
    if (textFields.has(key)) {
        return { [key]: value };
    }
    const unsigned = value.startsWith('-') ? value.slice(1) : value;
    const symbol = symbols.find(candidate => unsigned.startsWith(candidate));
    const price = isDefined(symbol) ? /^([\d,]+)(\.\d\d)?(?: (less|more) than previous)?$/u.exec(unsigned.slice(symbol.length)) : null;
    if (isDefined(price) && (!cents || isDefined(price.at(2)))) {
        const amount = Number(price[1].replaceAll(',', '') + (price.at(2)?.slice(1) ?? '00'));

        return { [`${key}_minor`]: value.startsWith('-') || price[3] === 'less' ? -amount : amount };
    }
    const quantity = /^(-?[\d,]+(?:\.\d{1,6})?) (\S+)$/u.exec(value);
    if (isDefined(quantity) && (key === 'balance' || key === 'amount')) {
        return { [`${key}_micro`]: convertToMicroUnits(Number(quantity[1].replaceAll(',', ''))), unit: quantity[2] };
    }

    return key === 'change' && value === 'same as previous' ? { change_minor: 0 } : { [key]: value };
};

const fields = (list: FinanceToolResultInterface['summary'], cents: boolean, symbols: readonly string[]) => {
    const facts: Record<string, string | number> = {};

    for (const { key, value } of list) {
        Object.assign(facts, field(key, value, cents, symbols));
    }

    return facts;
};

const invalidArguments = (observation: FinanceToolObservationInterface) => {
    const input = 'arguments' in observation.input ? observation.input.arguments : null;
    const tool = isFinanceChatTool(observation.tool) ? observation.tool : null;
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

    return isDefined(insightScope) ? { insightScope: { ...insightScope } } : {};
};

const amountRow = ({ dueDate, ...row }: FinanceChatVisualAmountInterface) => ({
    ...row,
    ...(isDefined(dueDate) && { dueDate: day(dueDate) })
});

const chart = (visual: FinanceChatVisual): Schema.JsonObject => {
    switch (visual.kind) {
        case FinanceChatVisualKindEnum.SAVINGS:
            return { ...visual, points: visual.points.map(point => ({ ...point })) };
        case FinanceChatVisualKindEnum.MONTHS:
            return { ...visual, months: visual.months.map(month => ({ ...month })) };
        case FinanceChatVisualKindEnum.AMOUNTS: {
            const { rows, other, ...details } = visual;
            return { ...details, rows: rows.map(amountRow), ...(isDefined(other) && { other: amountRow(other) }) };
        }
    }
};

const project = (observation: FinanceToolObservationInterface, household: FinanceHousehold): Schema.JsonObject => {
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
        (isFinanceChatTool(tool) && tool === FinanceChatToolEnum.SAVINGS_PLAN) ||
        result.summary.some(item => item.key === 'price');
    const symbols = [
        household.symbol,
        ...household.accounts.map(account => account.symbol),
        ...household.budgets.map(budget => budget.projection.symbol)
    ].sort((first, second) => second.length - first.length);
    const insightFacts = result[FINANCE_INSIGHT_FACTS];

    return {
        tool,
        currency: household.currency,
        asOf: day(clock),
        ...fields(result.summary, cents, symbols),
        rows: result.rows.map(row => fields(row, cents, symbols)),
        ...scope(result),
        names: result.resolvedNames,
        resolvedPeriod: result.resolvedPeriod,
        periods: result.periods.map(period => [day(period.from), day(period.to)]),
        ...(isDefined(note) && { [errors.has(note) ? 'error' : 'note']: note }),
        ...(isDefined(budgetPace) && { pace: budgetPace }),
        ...(isDefined(insightText) && { insightText }),
        ...(isDefined(insightFacts) && { insightFacts }),
        ...(isDefined(visual) && { visual: chart(visual) }),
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
                ...(!direct &&
                    isFinanceChatTool(tool) &&
                    (tool === FinanceChatToolEnum.MONEY_CHECK || tool === FinanceChatToolEnum.SAVINGS_PLAN) &&
                    /^[a-z]{3}$/iu.test(baseCurrency) && { currencyUnits: getFinanceCurrencyUnits(baseCurrency) }),
                clock: format(clock, "yyyy-MM-dd'T'HH:mm:ss.SSSxxx"),
                insight,
                direct
            },
            household:
                isFinanceChatTool(tool) &&
                tool === FinanceChatToolEnum.MONEY_CHECK &&
                !('arguments' in input && isRecord(input.arguments) && isDefined(input.arguments['price']))
                    ? { ...household, runwayCalendar: runwayCalendar(clock) }
                    : household
        },
        expected: project(observation, household)
    };
};
