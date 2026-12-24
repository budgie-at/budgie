import { expect } from 'e2e';

import { IconTitleSuggestionRowSelector } from '../../packages/app/src/transaction/components/icon-title-suggestion-row/icon-title-suggestion-row.selector.ts';
import { SimpleQuickFormSelector } from '../../packages/app/src/transaction/components/simple-quick-form/simple-quick-form.selector.ts';
import * as b from '../support/budgie/core.ts';
import { test } from '../support/budgie/test.ts';
import { navigateToTransactions, openTransactionForm, typeDigits } from '../support/budgie/transactions.ts';

const FIXTURE = '55-category-tag-suggestions.db';
const FIRST_TAG = `${IconTitleSuggestionRowSelector.Tag}.0`;
const SECOND_TAG = `${IconTitleSuggestionRowSelector.Tag}.1`;

const expectOnlySubscription = async (ctx: b.Ctx) => {
    await expect(b.byId(ctx.screen, FIRST_TAG)).toHaveText('Subscription');
    await b.expectNoId(ctx, SECOND_TAG);
};

test('55 new expense suggests only the repeated category tag and applies it on tap', { tags: ['transactions'] }, async ({ budgie }) => {
    const { ctx } = budgie;
    await budgie.start({ fixture: FIXTURE });
    await navigateToTransactions(ctx);
    await openTransactionForm(ctx, 'ActionItem.Expense', 'New Expense');
    await typeDigits(ctx, '18');
    await b.tapId(ctx, SimpleQuickFormSelector.CategorySelector);
    await b.selectCategoryBySearch(ctx, 'Entertainment');
    await expectOnlySubscription(ctx);
    await b.tapId(ctx, FIRST_TAG);
    await expect(b.byId(ctx.screen, SimpleQuickFormSelector.TagsSelectorTitle)).toHaveText('Subscription');
    await b.expectNoId(ctx, FIRST_TAG);
});

test('55 editing an untagged expense suggests only the repeated category tag', { tags: ['transactions'] }, async ({ budgie }) => {
    const { ctx } = budgie;
    await budgie.start({ fixture: FIXTURE });
    await b.openLink(ctx, 'budgie://transactions/8/expense/edit');
    await expect(b.byId(ctx.screen, SimpleQuickFormSelector.CategorySelectorTitle)).toHaveText('Entertainment');
    await expectOnlySubscription(ctx);
});
