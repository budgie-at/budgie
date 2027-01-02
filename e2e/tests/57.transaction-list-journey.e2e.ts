import { expect } from 'e2e';

import * as b from '../support/budgie/core.ts';
import * as m from '../support/budgie/misc.ts';
import { test } from '../support/budgie/test.ts';
import * as t from '../support/budgie/transactions.ts';

const CARD = (number: string) => `TransactionCard.Label.E2E_Journey_${number}`;
const EDITED_CARD_TEXT = /^E2E Journey 04, \$90(?:,|$)/;

test('57 expanded filtered list keeps the exact payment', { tags: ['transactions'] }, async ({ budgie }) => {
    const ctx = budgie.ctx;
    const { screen } = ctx;
    const id = (testId: string) => b.byId(screen, testId);
    const counter = (text: string) => expect(id('TransactionsPage.TransactionCount')).toHaveText(text, { timeout: 10_000 });
    const amount = (text: string) => expect(id('TransactionInfo.Amount')).toHaveText(text, { timeout: 10_000 });
    const link = (transactionId: number) => b.openLink(ctx, `budgie://transactions/${transactionId}/expense`);
    const backToList = async () => {
        await b.tapId(ctx, 'PageHeader.BackButton');
        await b.expectId(ctx, 'TransactionsPage.Container', 10_000);
        await b.expectNoId(ctx, 'TransactionInfo.Page');
    };
    const scrollToCard = async (number: string, direction: 'up' | 'down') => {
        await screen.scrollUntilVisible(id(CARD(number)), { direction, timeout: 120_000 });
        await b.scrollToCentre(ctx, CARD(number), direction);
    };

    await budgie.start({ fixture: '57-list-journey.db' });
    await t.navigateToTransactions(ctx);

    await b.phase('filter by account', async () => {
        await m.revealChip(ctx, 'TransactionFilters.CategoryChip', 'TransactionFilters.AccountChip', 'right');
        await b.tapId(ctx, 'TransactionFilters.AccountChip');
        await b.tapId(ctx, 'TransactionFilters.AccountOption.E2E Journey Cash');
        await b.tapId(ctx, 'TransactionFilters.AccountApplyButton');
        await counter('46 transactions');
    });

    await b.phase('edit amount and date of row 42', async () => {
        await scrollToCard('04', 'down');
        await t.openTransaction(ctx, 'E2E_Journey_04');
        await amount('$4');
        await b.tapId(ctx, 'TransactionInfo.EditButton.Label');
        await b.expectText(ctx, 'Edit Expense', 10_000);
        await b.tapId(ctx, 'TransactionForm.DatePicker');
        await b.expectId(ctx, 'DatePicker.Day.17', 10_000);
        await b.tapId(ctx, 'DatePicker.Day.17');
        await b.tapId(ctx, 'DatePicker.Done');
        await t.clearAmount(ctx);
        await t.typeDigits(ctx, '90');
        await b.tapId(ctx, 'TransactionForm.AmountInput');
        await b.expectNoId(ctx, 'TransactionKeypad.Digit.1');
        await b.tapId(ctx, 'TransactionForm.SubmitButton');
        await b.expectId(ctx, 'TransactionInfo.Page', 15_000);
        await amount('$90');
        await expect(screen.getByText(/^\w+day, \w+ 17, \d{4}/, { visible: true }).first()).toBeVisible();
    });

    await b.phase('old slot is gone and the updated payment is first', async () => {
        await b.tapId(ctx, 'PageHeader.BackButton');
        await b.expectId(ctx, CARD('05'), 10_000);
        await b.expectId(ctx, CARD('03'));
        await b.expectNoId(ctx, CARD('04'));
        await counter('46 transactions');
        await scrollToCard('04', 'up');
        if (b.isIos(ctx)) {
            await expect(id(CARD('04'))).toHaveText(EDITED_CARD_TEXT);
        } else {
            await expect(id(CARD('04'))).toHaveAccessibleName(EDITED_CARD_TEXT);
        }
        await b.expectId(ctx, CARD('45'));
        expect(await b.settledY(ctx, CARD('04'))).toBeLessThan(await b.settledY(ctx, CARD('45')));
    });

    await b.phase('the payment link opens the edited payment', async () => {
        await link(1004);
        await amount('$90');
        await backToList();
        await counter('46 transactions');
    });

    await b.phase('delete the same payment', async () => {
        await t.openTransaction(ctx, 'E2E_Journey_04');
        await amount('$90');
        await t.deleteTransaction(ctx);
        await counter('45 transactions');
        await b.expectId(ctx, CARD('45'));
        await b.expectNoId(ctx, CARD('04'));
    });

    await b.phase('deleted link leaves no page behind and the balance is right', async () => {
        await link(1004);
        await b.expectId(ctx, 'TransactionsPage.Container', 10_000);
        await b.expectNoId(ctx, 'TransactionInfo.Page');
        await link(1045);
        await amount('$45');
        await backToList();
        await counter('45 transactions');
        await b.tapId(ctx, 'TabBar.Home');
        await b.scrollTo(ctx, 'AccountCard.Balance.E2E_Journey_Cash.969');
        await b.expectId(ctx, 'AccountCard.Balance.E2E_Journey_Cash.969');
    });
});
