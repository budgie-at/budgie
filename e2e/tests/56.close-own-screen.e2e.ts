import { expect } from 'e2e';

import * as b from '../support/budgie/core.ts';
import * as i from '../support/budgie/imports.ts';
import * as s from '../support/budgie/settings.ts';
import { test } from '../support/budgie/test.ts';
import * as t from '../support/budgie/transactions.ts';

const IMPORTED_ROWS = 4_000;

const importedCsv = [
    'externalId,toAccount,category,operatedAt,toAmount,toCurrency,comment,mcc',
    ...Array.from({ length: IMPORTED_ROWS }, (_, index) => `${index},E2E Import,Food,04/10/2026 10:00:00,-1.00,USD,E2E Row ${index},`)
].join('\n');

const openTransactionInfo = async (ctx: b.Ctx, path: string): Promise<void> => {
    await t.navigateToTransactions(ctx);
    await b.openLink(ctx, `budgie://transactions/${path}`);
    await b.expectId(ctx, 'TransactionInfo.Page', 10_000);
};

const confirmWithInboxOpened = async (ctx: b.Ctx, question: string, action: string): Promise<void> => {
    await b.scrollTo(ctx, 'TransactionActionsMenu.DeleteButton');
    await b.tapId(ctx, 'TransactionActionsMenu.DeleteButton');
    await b.expectText(ctx, question, 10_000);
    await b.openLink(ctx, 'budgie://categorize');
    await b.alertButton(ctx.screen, action).tap();
    await expect(b.byText(ctx.screen, question)).toBeHidden({ timeout: 15_000 });
};

const expectInboxStays = async (ctx: b.Ctx): Promise<void> => {
    await b.sleep(3_000);
    await b.expectId(ctx, 'CategorizeInboxPage.Container', 3_000);
    await b.tapId(ctx, 'PageHeader.BackButton');
};

test('56 a screen opened over the undo refund confirmation stays', { tags: ['transactions'] }, async ({ budgie }) => {
    const ctx = budgie.ctx;
    await budgie.start({ fixture: '22.db' });
    await b.phase('consolidate the refund', async () => {
        await s.runMoneyDataUpgrade(ctx);
        await t.consolidateMatches(ctx);
    });
    await openTransactionInfo(ctx, '4/expense');
    await confirmWithInboxOpened(ctx, 'Undo refund?', 'Undo Refund');
    await expectInboxStays(ctx);
    await b.expectId(ctx, 'TransactionsPage.Container', 10_000);
    await b.expectId(ctx, 'TransactionCard.Amount.5', 10_000);
});

test('56 a screen opened over the delete confirmation stays', { tags: ['transactions'] }, async ({ budgie }) => {
    const ctx = budgie.ctx;
    await budgie.start({ fixture: '22.db' });
    await openTransactionInfo(ctx, '2/expense');
    await confirmWithInboxOpened(ctx, 'Are you sure?', 'Delete');
    await expectInboxStays(ctx);
    await b.expectId(ctx, 'TransactionsPage.Container', 10_000);
    await b.expectNoId(ctx, 'TransactionCard.Amount.2', 10_000);
});

test('56 a screen opened while a file is imported stays', { tags: ['import'] }, async ({ budgie }) => {
    const ctx = budgie.ctx;
    await budgie.start({ fixture: '22.db' });
    const fileUri = await budgie.stageImportFile('e2e-large-import.csv', importedCsv);
    await t.navigateToTransactions(ctx);
    await i.startCsvImport(ctx, fileUri);
    await b.openLink(ctx, 'budgie://categorize');
    await b.expectId(ctx, 'CategorizeInboxPage.Container', 10_000);
    await expectInboxStays(ctx);
    await b.expectId(ctx, 'TransactionsPage.Container', 60_000);
    await b.expectText(ctx, /^E2E Row \d+/);
});

test(
    '56 a screen opened while the payment plan is created stays',
    { tags: ['transactions'], platforms: ['android'] },
    async ({ budgie }) => {
        const ctx = budgie.ctx;
        await budgie.start({ fixture: '22.db' });
        await openTransactionInfo(ctx, '2/expense');
        await t.openInfoConversions(ctx);
        await b.tapText(ctx, 'Pay in parts');
        await b.expectSettledId(ctx, 'ConvertToInstallment.CreateButton');
        const databaseReleased = budgie.holdAndroidDatabase(4);
        await b.sleep(500);
        await b.tapId(ctx, 'ConvertToInstallment.CreateButton');
        await b.openLink(ctx, 'budgie://categorize');
        await databaseReleased;
        await b.expectText(ctx, 'Plan created', 10_000);
        await expectInboxStays(ctx);
        await b.expectId(ctx, 'TransactionInfo.Page', 10_000);
        await b.expectNoId(ctx, 'ConvertToInstallment.Page');
    }
);
