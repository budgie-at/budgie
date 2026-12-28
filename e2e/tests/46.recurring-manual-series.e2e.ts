import { scrollTo } from '@mobile-ci/e2e-simlock/steps';
import { expect } from 'e2e';

import * as bu from '../support/budgie/budget.ts';
import * as b from '../support/budgie/core.ts';
import { test } from '../support/budgie/test.ts';
import * as t from '../support/budgie/transactions.ts';

const ROW = 'RecurringPane.Row.E2E_Manual_Netflix';

test('46 recurring manual series', { tags: ['recurring'] }, async ({ budgie }) => {
    const ctx = budgie.ctx;

    await budgie.start({ fixture: '20.db' });

    await b.phase('create a monthly series in the form', async () => {
        await b.openLink(ctx, 'budgie://recurring/create');
        await b.expectId(ctx, 'RecurringForm.Page', 10_000);
        const kindBox = await b.byId(ctx.screen, 'RecurringForm.Kind.EXPENSE').boundingBox();
        const headerBox = await b.byId(ctx.screen, 'PageHeader.BackButton').boundingBox();
        if (kindBox === null || headerBox === null || kindBox.y < headerBox.y + headerBox.height) {
            throw new Error(
                `the recurring fields overlap the header: kind=${JSON.stringify(kindBox)}, header=${JSON.stringify(headerBox)}`
            );
        }
        await bu.fillAmount(ctx, 'RecurringForm.Amount', '15');
        await b.fillId(ctx, 'RecurringForm.Title', 'E2E Manual Netflix');
        await b.done(ctx);
        await b.tapId(ctx, 'RecurringForm.Repeat.MONTHLY');
        await b.tapId(ctx, 'RecurringForm.Category');
        await b.expectId(ctx, 'CategoryPickerBottomSheet.Input');
        await b.expectSettledId(ctx, 'CategoryPickerBottomSheet.Input');
        await b.tapId(ctx, 'CategoryPickerBottomSheet.Input');
        if (b.isIos(ctx)) {
            await b.expectId(ctx, 'inputView');
        }
        await expect(b.byId(ctx.screen, 'CategoryPickerBottomSheet.Input')).toBeFocused();
        await b.selectCategoryBySearch(ctx, 'Groceries');
        await b.tapId(ctx, 'RecurringForm.Kind.EXPENSE');
        await expect(b.byId(ctx.screen, 'RecurringForm.Category')).toHaveText(/Groceries/u);
        await b.scrollTo(ctx, 'RecurringForm.End.AFTER_COUNT');
        await b.tapId(ctx, 'RecurringForm.End.AFTER_COUNT');
        await b.scrollTo(ctx, 'RecurringForm.EndCount');
        await b.fillId(ctx, 'RecurringForm.EndCount', '700');
        await b.done(ctx);
        await b.tapId(ctx, 'RecurringForm.Save');
        await b.expectText(ctx, 'Check the repeat and end settings.');
        await b.expectId(ctx, 'RecurringForm.Page');
        await b.scrollTo(ctx, 'RecurringForm.End.NEVER');
        await b.tapId(ctx, 'RecurringForm.End.NEVER');
        await b.tapId(ctx, 'RecurringForm.Save');
        await b.expectId(ctx, 'RecurringDetail.Page', 10_000);
    });

    await b.phase('series is listed with its next date', async () => {
        await t.navigateToTransactions(ctx);
        await b.tapId(ctx, 'TransactionsPage.Tab.Recurring');
        await b.expectId(ctx, ROW, 10_000);
        await expect(b.byId(ctx.screen, ROW)).toHaveText(/E2E Manual Netflix[\s\S]*· Monthly/u);
    });

    await b.phase('open the series detail', async () => {
        await b.tapId(ctx, ROW);
        await b.expectId(ctx, 'RecurringDetail.Page', 10_000);
        await b.expectId(ctx, 'RecurringDetail.Amount');
    });

    await b.phase('a matching expense is linked automatically', async () => {
        await t.navigateToTransactions(ctx);
        await b.tapId(ctx, 'TransactionsPage.Tab.Transactions');
        await t.createExpense(ctx, {
            amount: '10',
            account: 'E2E Recurring Account',
            category: 'Groceries',
            comment: 'E2E Manual Netflix'
        });
        await t.openTransaction(ctx, 'E2E_Manual_Netflix');
        await b.scrollTo(ctx, 'TransactionActionsMenu.ViewRecurringButton');
        await b.tapId(ctx, 'TransactionActionsMenu.ViewRecurringButton');
        await b.expectId(ctx, 'RecurringDetail.Page', 10_000);
        await expect(b.byId(ctx.screen, 'RecurringDetail.Amount')).toHaveText(/^\$\s*15$/u);
        const historyRow = ctx.screen.getByTestId(/^RecurringDetail\.HistoryRow\.\d+$/u).first();
        await scrollTo(ctx.screen, historyRow, 'down');
        await expect(historyRow).toBeVisible({ timeout: 5_000 });
    });
});
