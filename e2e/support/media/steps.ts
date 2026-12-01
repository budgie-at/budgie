import { exec, type SimlockApi } from '@mobile-ci/e2e-simlock/exec';
import { expect } from 'e2e';

import * as accounts from '../budgie/accounts.ts';
import { createEntityFromTransaction } from '../budgie/categories.ts';
import { byId, done, expectId, expectSettledId, fillId, openLink, scrollTo, sleep, tapId, tapUntil, type Ctx } from '../budgie/core.ts';

/**
 * Steps only the media scenes and fixture builders take, each the port of the
 * subflow named in its doc comment (the PR suite no longer walks them).
 */

/** subflows/transactions/open-convert-to-refund-picker */
export async function openConvertToRefundPicker(ctx: Ctx, transactionId: number, candidateRowId: string): Promise<void> {
    await openLink(ctx, `budgie://transactions/${transactionId}/income`);
    await expectId(ctx, 'TransactionInfo.Page', 15_000);
    await scrollTo(ctx, 'TransactionInfo.ConvertButton');
    await sleep(400);
    await tapId(ctx, 'TransactionInfo.ConvertButton');
    await expectId(ctx, 'TransactionActionsMenu.ConvertToRefundButton', 5_000);
    await tapId(ctx, 'TransactionActionsMenu.ConvertToRefundButton');
    await expectId(ctx, candidateRowId, 15_000);
}

/** subflows/transactions/open-split-entries */
export async function openSplitEntries(ctx: Ctx, transactionId: number, lastRowId: string): Promise<void> {
    await openLink(ctx, `budgie://transactions/${transactionId}/expense/edit`);
    await expectId(ctx, 'TransactionFieldIcon.Split', 15_000);
    await tapId(ctx, 'TransactionFieldIcon.Split');
    await expectId(ctx, lastRowId, 10_000);
}

/** subflows/installment/open-convert-to-installment */
export async function openConvertToInstallment(ctx: Ctx, transactionId: number): Promise<void> {
    await openLink(ctx, `budgie://transactions/${transactionId}/expense`);
    await expectId(ctx, 'TransactionInfo.Page', 15_000);
    await scrollTo(ctx, 'TransactionInfo.ConvertButton');
    await sleep(400);
    await tapId(ctx, 'TransactionInfo.ConvertButton');
    await tapId(ctx, 'TransactionActionsMenu.ConvertToInstallmentButton');
    await expectId(ctx, 'ConvertToInstallment.Page', 10_000);
}

/** subflows/installment/create-installment-plan */
export async function createInstallmentPlan(ctx: Ctx, transactionId: number, progressId: string): Promise<void> {
    await openConvertToInstallment(ctx, transactionId);
    await tapId(ctx, 'ConvertToInstallment.CreateButton');
    await expectId(ctx, progressId, 15_000);
}

/** subflows/tags/create-tag-from-transaction */
export async function createTagFromTransaction(ctx: Ctx, name: string): Promise<void> {
    await createEntityFromTransaction(
        ctx,
        {
            selector: 'TransactionForm.TagsSelector',
            pickerInput: 'TagPickerBottomSheet.Input',
            createButton: 'TagPickerBottomSheet.CreateButton',
            formInput: 'TagForm.Input',
            submit: 'TagForm.Submit'
        },
        name
    );
    await expect(byId(ctx.screen, 'TagForm.Input')).toBeHidden();
}

/** tests/51.brokerage-stocks: a manual brokerage named `name` holding 25 BGTX bought at 96, ending on its institution page. */
export async function createBrokeragePosition(ctx: Ctx, name: string): Promise<void> {
    await accounts.openNewAccount(ctx);
    await scrollTo(ctx, 'CreateAccount.STOCKS');
    await tapUntil(ctx, 'CreateAccount.STOCKS', () => expectId(ctx, 'AccountForm.NameInput', 3_000));
    await fillId(ctx, 'AccountForm.NameInput', name);
    await tapId(ctx, 'AccountForm.NameInput.Label');
    await tapUntil(ctx, 'AccountForm.SubmitButton', () => expectId(ctx, 'HomePage.TotalBalance', 15_000));
    await scrollTo(ctx, `AccountCard.${name}`);
    await expectSettledId(ctx, `AccountCard.${name}`);
    await tapUntil(ctx, `AccountCard.${name}`, () => expectId(ctx, 'AccountDetails.Page', 5_000));
    await tapId(ctx, 'AccountDetails.InstitutionLink');
    await expectId(ctx, 'Institution.Page', 10_000);
    await scrollTo(ctx, 'Brokerage.AddPositionButton');
    await tapId(ctx, 'Brokerage.AddPositionButton');
    await expectSettledId(ctx, 'Brokerage.SearchInput');
    await fillId(ctx, 'Brokerage.SearchInput', 'BGTX');
    await expectId(ctx, 'Brokerage.Listing.BGTX', 15_000);
    await tapId(ctx, 'Brokerage.Listing.BGTX');
    await expectId(ctx, 'Brokerage.TradePage', 10_000);
    await expect(byId(ctx.screen, 'Brokerage.PriceInput')).toHaveValue(/\d/, { timeout: 10_000 });
    await scrollTo(ctx, 'Brokerage.QuantityInput');
    await tapId(ctx, 'Brokerage.QuantityInput');
    await expectId(ctx, 'inputView');
    for (const digit of '25') {
        await ctx.screen.getByText(digit, { exact: true }).last().tap();
    }
    await expect(byId(ctx.screen, 'Brokerage.QuantityInput')).toHaveValue('25');
    await done(ctx);
    await scrollTo(ctx, 'Brokerage.PriceInput');
    await fillId(ctx, 'Brokerage.PriceInput', '96');
    await expect(byId(ctx.screen, 'Brokerage.PriceInput')).toHaveValue('96');
    await done(ctx);
    await expect(byId(ctx.screen, 'Brokerage.SaveButton')).toBeEnabled({ timeout: 3_000 });
    await tapId(ctx, 'Brokerage.SaveButton');
    await expectId(ctx, 'Institution.Page', 15_000);
}

export const shellQuote = (value: string): string => `'${value.replaceAll("'", `'\\''`)}'`;

/**
 * A POSIX shell script on the farm worker, for what E2EDrop cannot do (read
 * a file back, the Mac's time zone). Works only on hosts whose CoreSimulator
 * still spawns the Mac's own /bin/sh (macOS 15).
 */
export async function workerShell(api: SimlockApi, leaseId: string, script: string): Promise<string> {
    const result = await exec(api, leaseId, ['spawn', '/bin/sh', '-c', script]);
    if (result.exitCode !== 0) throw new Error(`worker shell exited ${result.exitCode}: ${result.stderr.trim()}`);
    return result.stdout;
}
