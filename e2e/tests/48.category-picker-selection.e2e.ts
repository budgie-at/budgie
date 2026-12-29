import { expect } from 'e2e';

import * as bu from '../support/budgie/budget.ts';
import * as b from '../support/budgie/core.ts';
import * as r from '../support/budgie/rules.ts';
import { test } from '../support/budgie/test.ts';
import * as t from '../support/budgie/transactions.ts';

const COFFEE = 'CategorizeInboxGroupRow.EXPENSE|e2e confident coffee||';
const MOST_USED_CARDS = ['Groceries', 'Restaurants & Cafes', 'Housing & Utilities'].map(
    name => `CategoryPickerBottomSheet.Card.${name}.Label`
);

const expectReadingOrder = async (ctx: b.Ctx, testIds: readonly string[]) => {
    for (const testId of testIds) {
        await b.expectId(ctx, testId);
    }
    await expect
        .poll(
            async () => {
                let previous: { x: number; y: number; height: number } | null = null;
                for (const testId of testIds) {
                    const box = await b.byId(ctx.screen, testId).boundingBox();
                    if (box === null) {
                        return false;
                    }
                    if (previous !== null) {
                        const isSameRow = Math.abs(box.y - previous.y) < previous.height / 2;
                        if (isSameRow ? box.x <= previous.x : box.y <= previous.y) {
                            return false;
                        }
                    }
                    previous = box;
                }

                return true;
            },
            { timeout: 10_000 }
        )
        .toBe(true);
};

for (const dismissKeyboard of [false, true]) {
    test(
        `48 searched category applies from categorize inbox (${dismissKeyboard ? 'keyboard Done' : 'keyboard open'})`,
        { tags: ['categorize', 'picker'] },
        async ({ budgie }) => {
            const ctx = budgie.ctx;
            await budgie.start({ fixture: 'uncategorized-inbox.db' });
            await t.navigateToTransactions(ctx);
            await b.tapId(ctx, 'UncategorizedTransactionsPill.Button');
            await b.tapId(ctx, COFFEE);
            await b.tapText(ctx, 'More categories');
            await b.expectSettledId(ctx, 'CategoryPickerBottomSheet.Input');
            await expectReadingOrder(ctx, MOST_USED_CARDS);
            await b.fillId(ctx, 'CategoryPickerBottomSheet.Input', 'zzzz');
            await expect(ctx.screen.getByRole('button', { name: /zzzz/u })).toBeVisible();
            await b.expectNoId(ctx, 'CategoryPickerBottomSheet.Card.Groceries');
            await b.clearSearch(ctx, 'CategoryPickerBottomSheet.Input');
            await expectReadingOrder(ctx, MOST_USED_CARDS);
            await b.fillId(ctx, 'CategoryPickerBottomSheet.Input', 'Grocer');
            if (dismissKeyboard) {
                await b.done(ctx);
            }
            await b.tapId(ctx, 'CategoryPickerBottomSheet.Card.Groceries');
            await b.expectNoId(ctx, 'CategoryPickerBottomSheet.Input', 5_000);
            await expect(b.byId(ctx.screen, 'CategorizeInboxHero.Count')).toHaveText('1');
            await b.expectNoId(ctx, COFFEE);
            await b.tapId(ctx, 'PageHeader.BackButton');
            await b.tapId(ctx, 'TransactionCard.Label.E2E_Confident_Coffee');
            await b.expectId(ctx, 'TransactionInfo.Page');
            await expect(b.byId(ctx.screen, 'TransactionInfo.Row.Category')).toHaveAccessibleName(/Groceries/u);
        }
    );
}

test('48 searched category applies to transaction form', { tags: ['picker'] }, async ({ budgie }) => {
    const ctx = budgie.ctx;
    await budgie.start({ fixture: '25.db' });
    await t.navigateToTransactions(ctx);
    await t.openTransactionForm(ctx, 'ActionItem.Expense', 'New Expense');
    await t.selectAccount(ctx, 'Rules Test Account');
    await b.tapId(ctx, 'TransactionForm.CategorySelector');
    await b.expectSettledId(ctx, 'CategoryPickerBottomSheet.Input');
    await b.fillId(ctx, 'CategoryPickerBottomSheet.Input', 'Grocer');
    await b.tapId(ctx, 'CategoryPickerBottomSheet.Card.Groceries');
    await b.expectNoId(ctx, 'CategoryPickerBottomSheet.Input', 5_000);
    await expect(b.byId(ctx.screen, 'TransactionForm.CategorySelector.Title')).toHaveText('Groceries');
});

test('48 searched category applies to rule action', { tags: ['picker', 'rules'] }, async ({ budgie }) => {
    const ctx = budgie.ctx;
    await budgie.start({ fixture: '25.db' });
    await r.navigateToRules(ctx);
    await r.openCreateRuleForm(ctx);
    await b.tapId(ctx, 'RuleForm.Action.0.CategorySelector');
    await b.expectSettledId(ctx, 'CategoryPickerBottomSheet.Input');
    await b.fillId(ctx, 'CategoryPickerBottomSheet.Input', 'Grocer');
    await b.tapId(ctx, 'CategoryPickerBottomSheet.Card.Groceries');
    await b.expectNoId(ctx, 'CategoryPickerBottomSheet.Input', 5_000);
    await expect(b.byId(ctx.screen, 'RuleForm.Action.0.CategorySelector.Value')).toHaveText('Groceries');
});

test('48 searched category applies to budget limit', { tags: ['picker', 'budget'] }, async ({ budgie }) => {
    const ctx = budgie.ctx;
    await budgie.start({ fixture: 'budget-base.db', wait: 'tabbar' });
    await bu.openEmptyBudget(ctx);
    await bu.chooseEmptyCanvas(ctx);
    const scrollToAddButton = b.isIos(ctx) ? b.scrollTo : b.scrollToCentre;
    await scrollToAddButton(ctx, 'BudgetSetup.CategoryLimitAddButton');
    await b.tapId(ctx, 'BudgetSetup.CategoryLimitAddButton');
    await b.expectSettledId(ctx, 'CategoryPickerBottomSheet.Input');
    await b.fillId(ctx, 'CategoryPickerBottomSheet.Input', 'Grocer');
    await b.tapId(ctx, 'CategoryPickerBottomSheet.Card.Groceries');
    await b.expectNoId(ctx, 'CategoryPickerBottomSheet.Input', 5_000);
    await b.expectId(ctx, 'BudgetSetup.CategoryLimit.0.Row');
    await b.expectText(ctx, 'Groceries');
});

test('48 shared account and tag pickers apply selections', { tags: ['picker'] }, async ({ budgie }) => {
    const ctx = budgie.ctx;
    await budgie.start({ fixture: '25.db' });
    await t.navigateToTransactions(ctx);
    await t.openTransactionForm(ctx, 'ActionItem.Expense', 'New Expense');
    await b.tapId(ctx, 'TransactionForm.AccountSelector');
    await b.expectSettledId(ctx, 'AccountPickerBottomSheet.Input');
    await b.fillId(ctx, 'AccountPickerBottomSheet.Input', 'Rules Test');
    await b.tapId(ctx, 'AccountPickerBottomSheet.Option.Rules Test Account');
    await b.expectNoId(ctx, 'AccountPickerBottomSheet.Input', 5_000);
    await expect(b.byId(ctx.screen, 'TransactionForm.SelectedAccount.Rules_Test_Account')).toHaveText('Rules Test Account');
    await b.tapId(ctx, 'TransactionForm.TagsSelector');
    await b.expectSettledId(ctx, 'TagPickerBottomSheet.Input');
    await b.fillId(ctx, 'TagPickerBottomSheet.Input', 'Rules Test Tag');
    await b.tapId(ctx, 'TagPickerBottomSheet.Card.Rules Test Tag');
    await b.tapId(ctx, 'tags-selector-modal-done-button');
    await b.expectNoId(ctx, 'TagPickerBottomSheet.Input', 5_000);
    await expect(b.byId(ctx.screen, 'TransactionForm.TagsSelector.Title')).toHaveText(/Rules\sTest\sTag/u);
});
