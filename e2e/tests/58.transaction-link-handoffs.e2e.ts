import { expect } from 'e2e';

import * as b from '../support/budgie/core.ts';
import { test } from '../support/budgie/test.ts';
import * as t from '../support/budgie/transactions.ts';

test('58 payment links open only the intended payment', { tags: ['transactions'] }, async ({ budgie }) => {
    const ctx = budgie.ctx;
    const { screen } = ctx;
    const id = (testId: string) => b.byId(screen, testId);
    const top = (testId: string) => screen.getByTestId(testId, { visible: true }).last();
    const open = (path: string) => b.openLink(ctx, `budgie://transactions/${path}`);
    const amount = (value: string) => expect(top('TransactionInfo.Amount')).toHaveText(value, { timeout: 10_000 });
    const otherAccountExpense = async (value: string) => {
        await amount(value);
        await expect(id('TransactionInfo.Row.Account')).toHaveAccessibleName('Account, E2E Journey Other');
    };
    const back = async () => {
        await b.tapId(ctx, 'PageHeader.BackButton');
        await b.expectId(ctx, 'TransactionsPage.Container', 10_000);
        await b.expectNoId(ctx, 'TransactionInfo.Page');
    };
    const backToBack = async (first: number, second: number, secondAmount: string, firstAmount: string) => {
        await ctx.device.openLink(`budgie://transactions/${first}/expense`);
        await ctx.device.openLink(`budgie://transactions/${second}/expense`);
        await amount(secondAmount);
        await top('PageHeader.BackButton').tap();
        await amount(firstAmount);
        await back();
    };

    await budgie.start({ fixture: '57-list-journey.db' });
    await t.navigateToTransactions(ctx);

    await b.phase('two payments with one title', async () => {
        await open('1201/expense');
        await otherAccountExpense('$71');
        await back();
        await open('1202/expense');
        await otherAccountExpense('$82');
        await back();
    });

    await b.phase('edit link changes only its payment', async () => {
        await open('1202/expense/edit');
        await b.expectText(ctx, 'Edit Expense', 10_000);
        await t.clearAmount(ctx);
        await t.typeDigits(ctx, '93');
        await b.tapId(ctx, 'TransactionForm.SubmitButton');
        await b.expectNoId(ctx, 'TransactionForm.SubmitButton', 15_000);
        await b.expectId(ctx, 'TransactionsPage.Container', 10_000);
        await b.expectNoId(ctx, 'TransactionInfo.Page');
        await open('1202/expense');
        await otherAccountExpense('$93');
        await back();
        await open('1201/expense');
        await otherAccountExpense('$71');
        await back();
    });

    await b.phase('hidden source opens its canonical transfer', async () => {
        await open('1205/expense');
        await amount('$64');
        await expect(screen.getByText('E2E Journey Canonical', { visible: true }).first()).toBeVisible();
        await expect(id('TransactionInfo.Row.FromAccount')).toHaveAccessibleName('From account, E2E Journey Other');
        await expect(id('TransactionInfo.Row.ToAccount')).toHaveAccessibleName('To account, E2E Journey Target');
        await back();
    });

    await b.phase('back-to-back links stack in the order they were opened', async () => {
        await backToBack(1201, 1202, '$93', '$71');
        await backToBack(1202, 1201, '$71', '$93');
    });
});
