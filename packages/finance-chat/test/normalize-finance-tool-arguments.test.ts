import { describe, expect, it } from 'bun:test';

import { SpendingKindEnum } from '@budgie/contracts';

import { FinanceChatToolEnum } from '../src/engine/enum/finance-chat-tool.enum';
import { FinancePeriodEnum } from '../src/engine/enum/finance-period.enum';
import { normalizeFinanceToolArguments } from '../src/engine/utils/normalize-finance-tool-arguments.util';
import { FinanceGroupByEnum } from '../src/tool/enum/finance-group-by.enum';

describe('normalizeFinanceToolArguments', () => {
    it.each([FinanceChatToolEnum.RECURRING_CHARGES, FinanceChatToolEnum.ACCOUNT_BALANCES])(
        'returns an empty object for zero-arg tool %s even when junk arguments are supplied',
        tool => {
            expect(normalizeFinanceToolArguments(tool, { period: 'THIS_MONTH', extra: 123 })).toEqual({});
            expect(normalizeFinanceToolArguments(tool, 'not-an-object')).toEqual({});
            expect(normalizeFinanceToolArguments(tool, null)).toEqual({});
        }
    );

    it.each(['€1,500.99', '1.500,99 €', '1 500,99', '1500.99'])('reads a price written as %s', price => {
        expect(normalizeFinanceToolArguments(FinanceChatToolEnum.MONEY_CHECK, { price })).toEqual({ price: 1500.99 });
    });

    it('keeps decimal commas and leaves invalid arguments for schema rejection', () => {
        expect(normalizeFinanceToolArguments(FinanceChatToolEnum.SAVINGS_PLAN, { target: '10,000', monthly: '15,99' })).toEqual({
            target: 10_000,
            monthly: 15.99
        });
        expect(normalizeFinanceToolArguments(FinanceChatToolEnum.MONEY_CHECK, { price: 0 })).toEqual({ price: 0 });
        const invalid = { monthly: '10 to 20', months: '€2', target: '5k' };

        expect(normalizeFinanceToolArguments(FinanceChatToolEnum.SAVINGS_PLAN, invalid)).toEqual(invalid);
    });

    it.each(['Total', 'all', 'All Spending', 'All Categories'])('preserves a possible merchant named %s', merchant => {
        expect(normalizeFinanceToolArguments(FinanceChatToolEnum.SPENDING_TREND, { merchant })).toEqual({ filter: merchant });
    });

    it('returns non-plain-record inputs unchanged for parameterized tools', () => {
        expect(normalizeFinanceToolArguments(FinanceChatToolEnum.SPENDING_SUMMARY, null)).toBeNull();
        expect(normalizeFinanceToolArguments(FinanceChatToolEnum.SPENDING_SUMMARY, ['a'])).toEqual(['a']);
        expect(normalizeFinanceToolArguments(FinanceChatToolEnum.SPENDING_SUMMARY, 'text')).toBe('text');
    });

    it('strips null, undefined and blank strings and trims non-empty strings', () => {
        expect(
            normalizeFinanceToolArguments(FinanceChatToolEnum.SPENDING_SUMMARY, {
                period: '  this month ',
                filter: '   ',
                groupBy: null,
                kind: undefined
            })
        ).toEqual({ period: FinancePeriodEnum.THIS_MONTH });
    });

    it('remaps common LLM key aliases when the canonical key is absent and preserves canonical keys', () => {
        expect(
            normalizeFinanceToolArguments(FinanceChatToolEnum.SPENDING_SUMMARY, {
                category: 'Food',
                period: 'month'
            })
        ).toEqual({
            filter: 'Food',
            period: FinancePeriodEnum.THIS_MONTH
        });
        expect(
            normalizeFinanceToolArguments(FinanceChatToolEnum.SPENDING_SUMMARY, {
                filter: 'Groceries',
                category: 'Ignored'
            })
        ).toMatchObject({ filter: 'Groceries' });
        expect(
            normalizeFinanceToolArguments(FinanceChatToolEnum.COMPARE_PERIODS, {
                merchant: 'Silpo',
                currentPeriod: 'current-month',
                previousPeriod: 'prev month'
            })
        ).toEqual({
            filter: 'Silpo',
            period: FinancePeriodEnum.THIS_MONTH,
            previousPeriod: FinancePeriodEnum.LAST_MONTH
        });
        expect(
            normalizeFinanceToolArguments(FinanceChatToolEnum.FIND_TRANSACTIONS, {
                shop: 'Netflix',
                limit: '12'
            })
        ).toEqual({
            query: 'Netflix',
            period: FinancePeriodEnum.THIS_MONTH,
            limit: 8
        });
        expect(
            normalizeFinanceToolArguments(FinanceChatToolEnum.BUDGET_STATUS, {
                name: 'Monthly'
            })
        ).toEqual({ budget: 'Monthly' });
    });

    it('normalizes period synonyms, LAST_N_DAYS objects, groupBy, kind and clamps numeric fields', () => {
        expect(
            normalizeFinanceToolArguments(FinanceChatToolEnum.SPENDING_SUMMARY, {
                period: { period: 'last-n-days', days: '400' },
                groupBy: 'shops',
                kind: 'earnings'
            })
        ).toEqual({
            period: { period: FinancePeriodEnum.LAST_N_DAYS, days: 366 },
            groupBy: FinanceGroupByEnum.MERCHANT,
            kind: SpendingKindEnum.INCOME
        });
        expect(
            normalizeFinanceToolArguments(FinanceChatToolEnum.SPENDING_SUMMARY, {
                period: 'current-year',
                groupBy: 'categories',
                kind: 'spending'
            })
        ).toEqual({
            period: FinancePeriodEnum.THIS_YEAR,
            groupBy: FinanceGroupByEnum.CATEGORY,
            kind: SpendingKindEnum.EXPENSE
        });
        expect(
            normalizeFinanceToolArguments(FinanceChatToolEnum.SPENDING_SUMMARY, {
                period: 'all-time'
            })
        ).toEqual({
            period: 'ALL_TIME'
        });
        expect(
            normalizeFinanceToolArguments(FinanceChatToolEnum.SPENDING_SUMMARY, {
                period: 'all'
            })
        ).toEqual({
            period: 'ALL'
        });
        expect(
            normalizeFinanceToolArguments(FinanceChatToolEnum.FIND_TRANSACTIONS, {
                query: 'ATB',
                period: 'prev-quarter',
                limit: 0
            })
        ).toEqual({
            query: 'ATB',
            period: FinancePeriodEnum.LAST_QUARTER,
            limit: 1
        });
    });

    it('fills omitted period defaults for SPENDING_SUMMARY, FIND_TRANSACTIONS and COMPARE_PERIODS', () => {
        expect(normalizeFinanceToolArguments(FinanceChatToolEnum.SPENDING_SUMMARY, {})).toEqual({
            period: FinancePeriodEnum.THIS_MONTH
        });
        expect(normalizeFinanceToolArguments(FinanceChatToolEnum.FIND_TRANSACTIONS, { query: 'Uber' })).toEqual({
            query: 'Uber',
            period: FinancePeriodEnum.THIS_MONTH
        });
        expect(normalizeFinanceToolArguments(FinanceChatToolEnum.COMPARE_PERIODS, {})).toEqual({
            period: FinancePeriodEnum.THIS_MONTH,
            previousPeriod: FinancePeriodEnum.LAST_MONTH
        });
    });
});
