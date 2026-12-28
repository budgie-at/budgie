import { expect } from 'e2e';

import * as bu from '../support/budgie/budget.ts';
import * as c from '../support/budgie/categories.ts';
import * as b from '../support/budgie/core.ts';
import { test } from '../support/budgie/test.ts';
import * as t from '../support/budgie/transactions.ts';

const ROW = 'RecurringPane.Row.E2E_Manual_Netflix';
const EDITED_ROW = 'RecurringPane.Row.E2E_Family_Netflix';
const RENT = 'RecurringPane.Row.E2E_Recurring_Rent';
const EDITED_RENT = 'RecurringPane.Row.E2E_Home_Rent';
const GYM = 'RecurringPane.Row.E2E_Recurring_Gym';

test('46 recurring manual series', { tags: ['recurring'] }, async ({ budgie }) => {
    const ctx = budgie.ctx;
    const openList = async () => {
        await t.navigateToTransactions(ctx);
        await b.tapId(ctx, 'TransactionsPage.Tab.Recurring');
    };
    const editTitle = async (title: string) => {
        await b.tapId(ctx, 'RecurringDetail.EditButton');
        await b.expectId(ctx, 'RecurringForm.Title');
        await b.fillFocusedId(ctx, 'RecurringForm.Title', title);
        await b.done(ctx);
    };
    const saveAndReturnToList = async (row: string) => {
        await b.tapId(ctx, 'RecurringForm.Save');
        await b.expectSettledId(ctx, 'RecurringDetail.EditButton');
        await b.tapId(ctx, 'PageHeader.BackButton');
        await b.expectId(ctx, row, 10_000);
    };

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
        await openList();
        await b.expectId(ctx, ROW, 10_000);
        await expect(b.byId(ctx.screen, ROW)).toHaveText(/E2E Manual Netflix[\s\S]*· Monthly/u);
    });

    await b.phase('open the series detail', async () => {
        await b.tapId(ctx, ROW);
        await b.expectId(ctx, 'RecurringDetail.Page', 10_000);
        await b.expectId(ctx, 'RecurringDetail.Amount');
    });

    await b.phase('edit the manual series and take ownership of detected rent', async () => {
        await editTitle('E2E Family Netflix');
        await b.tapId(ctx, 'RecurringForm.Repeat.WEEKLY');
        await saveAndReturnToList(EDITED_ROW);
        await b.tapId(ctx, RENT);
        await editTitle('E2E Home Rent');
        await b.scrollTo(ctx, 'RecurringForm.Category');
        await b.expectSettledId(ctx, 'RecurringForm.Category');
        await b.tapId(ctx, 'RecurringForm.Category');
        await b.selectCategoryBySearch(ctx, 'Entertainment');
        await saveAndReturnToList(EDITED_RENT);
    });

    await b.phase('dismiss the edited rent and undo', async () => {
        await c.swipeRowToDelete(ctx, EDITED_RENT);
        await b.expectNoId(ctx, EDITED_RENT, 10_000);
        await b.tapId(ctx, 'AppToast.ActionButton');
        await b.expectId(ctx, EDITED_RENT, 10_000);
    });

    await b.phase('leave gym dismissed', async () => {
        await c.swipeRowToDelete(ctx, GYM);
        await b.expectNoId(ctx, GYM, 10_000);
        await b.expectId(ctx, 'AppToast.ActionButton');
    });

    for (const launch of ['refresh', 'reuse']) {
        await b.phase(`retain edits and payment history on same-day ${launch}`, async () => {
            await ctx.app.restart();
            await b.expectId(ctx, 'TabBar.Home', 30_000);
            await openList();
            await b.expectId(ctx, EDITED_ROW, 10_000);
            await expect(b.byId(ctx.screen, EDITED_ROW)).toHaveText(/E2E Family Netflix[\s\S]*· Weekly/u);
            await b.expectNoId(ctx, ROW);
            await b.expectNoId(ctx, GYM);
            await b.tapId(ctx, EDITED_ROW);
            await b.expectId(ctx, 'RecurringDetail.Page');
            await b.scrollTo(ctx, 'RecurringDetail.RemoveButton');
            await expect(b.byId(ctx.screen, 'RecurringDetail.RemoveButton')).toHaveText('Delete');
            await b.tapId(ctx, 'PageHeader.BackButton');
            await b.expectId(ctx, EDITED_RENT, 10_000);
            await b.expectNoId(ctx, RENT);
            await b.tapId(ctx, EDITED_RENT);
            await b.expectText(ctx, /Entertainment · Every month/u);
            await b.expectText(ctx, 'Payments');
            await b.expectText(ctx, /^4$/u);
            for (const transactionId of [4, 3, 2, 1]) {
                const payment = `RecurringDetail.HistoryRow.${transactionId}`;
                await b.scrollTo(ctx, payment);
                await b.expectId(ctx, payment);
            }
        });
    }
});
