import { expect } from 'e2e';

import * as b from '../support/budgie/core.ts';
import { test } from '../support/budgie/test.ts';
import * as t from '../support/budgie/transactions.ts';

test('58 payment links open only the intended payment', { tags: ['transactions'] }, async ({ budgie }) => {
    const ctx = budgie.ctx;
    const amount = b.byId(ctx.screen, 'TransactionInfo.Amount');
    const open = (path: string) => b.openLink(ctx, `budgie://transactions/${path}`);
    const back = async () => {
        await b.tapId(ctx, 'PageHeader.BackButton');
        await b.expectId(ctx, 'TransactionsPage.Container', 10_000);
    };

    await budgie.start({ fixture: '57-list-journey.db' });
    await t.navigateToTransactions(ctx);

    await b.phase('two payments with one title', async () => {
        await open('1201/expense');
        await expect(amount).toHaveText('$7', { timeout: 10_000 });
        await back();
        await open('1202/expense');
        await expect(amount).toHaveText('$8', { timeout: 10_000 });
        await back();
    });

    await b.phase('edit link changes only its payment', async () => {
        await open('1202/expense/edit');
        await b.expectText(ctx, 'Edit Expense', 10_000);
        await t.clearAmount(ctx);
        await t.typeDigits(ctx, '9');
        await b.tapId(ctx, 'TransactionForm.SubmitButton');
        await b.expectNoId(ctx, 'TransactionForm.SubmitButton', 15_000);
        await b.expectId(ctx, 'TransactionsPage.Container', 10_000);
        await b.expectNoId(ctx, 'TransactionInfo.Page');
        await open('1202/expense');
        await expect(amount).toHaveText('$9', { timeout: 10_000 });
        await back();
        await open('1201/expense');
        await expect(amount).toHaveText('$7', { timeout: 10_000 });
        await back();
    });

    await b.phase('hidden source opens its canonical transfer', async () => {
        await open('1205/expense');
        await b.expectId(ctx, 'TransactionInfo.Row.FromAccount', 10_000);
        await b.expectId(ctx, 'TransactionInfo.Row.ToAccount');
        await back();
    });

    await b.phase('a second link interrupts the first', async () => {
        await ctx.device.openLink('budgie://transactions/1201/expense');
        await ctx.device.openLink('budgie://transactions/1202/expense');
        await expect(ctx.screen.getByTestId('TransactionInfo.Amount').last()).toHaveText('$9', { timeout: 10_000 });
    });
});
