import { scrollTo } from '@mobile-ci/e2e-simlock/steps';
import { expect } from 'e2e';

import * as accounts from '../support/budgie/accounts.ts';
import * as core from '../support/budgie/core.ts';
import { test } from '../support/budgie/test.ts';
import { expectTransactionSubtitle } from '../support/budgie/transactions.ts';

test('51 manual brokerage with stocks', { tags: ['accounts'] }, async ({ budgie }) => {
    const { ctx } = budgie;
    const { screen } = ctx;
    const position = 'AccountCard.Budgie Example Holdings';
    const typeDigits = async (testId: string, digits: string) => {
        await core.scrollTo(ctx, testId);
        await core.typeAmountDigits(ctx, testId, digits);
        await core.done(ctx);
    };
    const replaceDigits = async (testId: string, digits: string) => {
        await core.scrollTo(ctx, testId);
        await core.fillId(ctx, testId, digits);
        await expect(core.byId(screen, testId)).toHaveValue(digits);
        await core.done(ctx);
    };
    const pickSecurity = async (symbol: string) => {
        await core.scrollTo(ctx, 'Brokerage.AddPositionButton');
        await core.tapId(ctx, 'Brokerage.AddPositionButton');
        await core.expectSettledId(ctx, 'Brokerage.SearchInput');
        await core.fillId(ctx, 'Brokerage.SearchInput', symbol);
        await core.expectId(ctx, `Brokerage.Listing.${symbol}`, 15_000);
        await core.tapId(ctx, `Brokerage.Listing.${symbol}`);
        await core.expectId(ctx, 'Brokerage.TradePage', 10_000);
        await core.expectId(ctx, 'Brokerage.SecurityButton');
    };
    const saveTrade = async (destinationId: string) => {
        await expect(core.byId(screen, 'Brokerage.SaveButton')).toBeEnabled({ timeout: 3_000 });
        await core.tapId(ctx, 'Brokerage.SaveButton');
        await core.expectId(ctx, destinationId, 15_000);
    };

    await budgie.start({ fixture: '01.db' });

    await core.phase('create a manual brokerage', async () => {
        await accounts.openNewAccount(ctx);
        await core.scrollTo(ctx, 'CreateAccount.STOCKS');
        await core.tapUntil(ctx, 'CreateAccount.STOCKS', () =>
            core.expectId(ctx, 'AccountForm.NameInput', core.isIos(ctx) ? 3_000 : undefined)
        );
        await core.fillId(ctx, 'AccountForm.NameInput', 'E2E Broker');
        await core.tapId(ctx, 'AccountForm.NameInput.Label');
        await core.tapUntil(ctx, 'AccountForm.SubmitButton', () => core.expectId(ctx, 'HomePage.TotalBalance', 15_000));
        await core.scrollTo(ctx, 'AccountCard.E2E Broker');
        await core.expectSettledId(ctx, 'AccountCard.E2E Broker');
        await core.tapUntil(ctx, 'AccountCard.E2E Broker', () => core.expectId(ctx, 'AccountDetails.Page', 5_000));
        await core.tapId(ctx, 'AccountDetails.InstitutionLink');
        await core.expectId(ctx, 'Institution.Page', 10_000);
        await core.expectText(ctx, 'No positions yet');
    });

    await core.phase('add a position found by ticker', async () => {
        await pickSecurity('BGTX');
        await expect(core.byId(screen, 'Brokerage.PriceInput')).toHaveValue('120', { timeout: 10_000 });
        await typeDigits('Brokerage.QuantityInput', '10');
        await replaceDigits('Brokerage.PriceInput', '100');
        await core.expectText(ctx, 'Buy BGTX');
        await expect(core.byId(screen, 'Brokerage.SaveButton')).toHaveText(/Buy · \$1,000/, { timeout: 3_000 });
        await saveTrade('Institution.Page');
    });

    await core.phase('the position is valued on the brokerage and on Home', async () => {
        await core.scrollTo(ctx, position);
        await expect(core.byId(screen, position)).toHaveText(/10 BGTX, worth \$1,200/, { timeout: 30_000 });
        await core.scrollTo(ctx, 'Brokerage.GainLine', 'up');
        await expect(core.byId(screen, 'Brokerage.GainLine')).toHaveText(/▲ \$200/, { timeout: 10_000 });
        await core.tapId(ctx, 'PageHeader.BackButton');
        await core.expectId(ctx, 'AccountDetails.Page', 10_000);
        await core.tapId(ctx, 'PageHeader.BackButton');
        await core.expectId(ctx, 'HomePage.TotalBalance', 10_000);
        await core.scrollTo(ctx, 'HomeHolding.YAHOO:BGTX', 'up');
        await expect(core.byId(screen, 'HomeHolding.Value.YAHOO:BGTX')).toHaveText(/\$1,200/, { timeout: 10_000 });
        await expect(core.byId(screen, 'HomeSection.Return.STOCKS')).toHaveText(/▲ 20\.00%/, { timeout: 10_000 });
        await core.expectNoId(ctx, 'HomeHolding.Return.YAHOO:BGTX');
        await expect(core.byId(screen, 'HomeHolding.Caption.YAHOO:BGTX')).toHaveText(/^10 BGTX/);
        await core.expectNoId(ctx, 'AccountCard.E2E Broker');
    });

    await core.phase('the holding opens the stock, its account opens the broker and sells', async () => {
        await core.scrollToCentered(ctx, 'HomeHolding.YAHOO:BGTX');
        await core.tapUntil(ctx, 'HomeHolding.YAHOO:BGTX', () => core.expectId(ctx, 'CurrencyMarket.Header.BGTX', 10_000));
        await core.expectText(ctx, '10 BGTX', 10_000);
        await core.expectText(ctx, '$1,200', 10_000);
        const heldIn = screen.getByRole('button', { name: /^E2E Broker/ }).first();
        await scrollTo(screen, heldIn);
        await heldIn.tap();
        await core.expectId(ctx, 'AccountDetails.Page', 10_000);
        await expect(core.byId(screen, 'AccountDetails.InstitutionLink')).toHaveText(/E2E Broker/, { timeout: 10_000 });
        await core.tapId(ctx, 'AccountDetails.InstitutionLink');
        await core.expectId(ctx, 'Institution.Page', 10_000);
        await core.tapId(ctx, 'PageHeader.BackButton');
        await core.expectId(ctx, 'AccountDetails.Page', 10_000);
        await core.tapUntil(ctx, 'AccountDetails.ActionsButton', () => core.expectId(ctx, 'Brokerage.SellButton', 5_000));
        await core.tapId(ctx, 'Brokerage.SellButton');
        await core.expectId(ctx, 'Brokerage.TradePage', 10_000);
        await typeDigits('Brokerage.QuantityInput', '40');
        await expect(core.byId(screen, 'Brokerage.QuantityHint')).toHaveText(/Only 10 shares held/, { timeout: 3_000 });
        await expect(core.byId(screen, 'Brokerage.SaveButton')).toBeDisabled();
        await core.fillId(ctx, 'Brokerage.QuantityInput', '4');
        await core.done(ctx);
        await expect(core.byId(screen, 'Brokerage.PriceInput')).toHaveValue('120', { timeout: 10_000 });
        await replaceDigits('Brokerage.PriceInput', '125');
        await replaceDigits('Brokerage.FeeInput', '5');
        await expect(core.byId(screen, 'Brokerage.SaveButton')).toHaveText(/Sell · \$495/, { timeout: 3_000 });
        await saveTrade('AccountDetails.Page');
    });

    await core.phase('the market screen shows the realized return', async () => {
        await core.expectId(ctx, 'AccountDetails.MarketLink', 10_000);
        await core.tapId(ctx, 'AccountDetails.MarketLink');
        await core.expectId(ctx, 'CurrencyMarket.Header.BGTX', 10_000);
        await core.expectText(ctx, '6 BGTX');
        await core.scrollTo(ctx, 'CurrencyMarket.Holdings.RealizedProfit.BGTX');
        await core.expectText(ctx, '+$95', 10_000);
    });

    await core.phase('editing the buy to the broker total moves the cost basis', async () => {
        await core.openLink(ctx, 'budgie://institution/1');
        await core.expectId(ctx, 'Institution.Page', 10_000);
        const buy = screen.getByRole('button', { name: /^Buy BGTX, \$1,000/ }).first();
        await scrollTo(screen, buy);
        await buy.tap();
        await core.expectId(ctx, 'TransactionInfo.Page', 10_000);
        await core.tapId(ctx, 'TransactionInfo.EditButton');
        await core.expectId(ctx, 'Brokerage.TradePage', 10_000);
        await expect(core.byId(screen, 'Brokerage.TotalInput')).toHaveValue('1000');
        await replaceDigits('Brokerage.TotalInput', '1100');
        await expect(core.byId(screen, 'Brokerage.PriceInput')).toHaveValue('110');
        await saveTrade('TransactionInfo.Page');
        await core.openLink(ctx, 'budgie://institution/1');
        await core.expectId(ctx, 'Institution.Page', 10_000);
        await core.scrollTo(ctx, position);
        await core.tapUntil(ctx, position, () => core.expectId(ctx, 'CurrencyMarket.Header.BGTX', 10_000));
        await core.scrollTo(ctx, 'CurrencyMarket.Holdings.CostBasis.BGTX');
        await core.expectText(ctx, '$660', 10_000);
        await core.scrollTo(ctx, 'CurrencyMarket.Holdings.RealizedProfit.BGTX');
        await core.expectText(ctx, '+$55', 10_000);
    });

    await core.phase('a euro-quoted listing shows its price change in euros', async () => {
        await core.openLink(ctx, 'budgie://institution/1');
        await core.expectId(ctx, 'Institution.Page', 10_000);
        if (core.isIos(ctx)) {
            await expect(screen.getByRole('button', { name: /^Sell BGTX, \$495, 4 BGTX @ \$125, Fee \$5/ }).first()).toBeVisible({
                timeout: 10_000
            });
        } else {
            await expectTransactionSubtitle(
                ctx,
                screen.getByRole('button', { name: /^Sell BGTX, \$495$/ }).first(),
                /^4 BGTX @ \$125, Fee \$5$/
            );
        }
        await pickSecurity('BGEU');
        await typeDigits('Brokerage.QuantityInput', '1');
        await replaceDigits('Brokerage.PriceInput', '100');
        await saveTrade('Institution.Page');
        await core.scrollTo(ctx, 'AccountCard.Budgie Euro Fund');
        await core.tapUntil(ctx, 'AccountCard.Budgie Euro Fund', () => core.expectId(ctx, 'CurrencyMarket.Header.BGEU', 10_000));
        await core.expectText(ctx, /\+€\d+\.\d{2} \(/, 10_000);
        await core.scrollTo(ctx, 'CurrencyMarket.Holdings.Value.BGEU');
        await core.expectText(ctx, /At €120\.00 ≈ \$/, 10_000);
    });

    await core.phase('selling a restored position brings its archived cash account back', async () => {
        await core.openLink(ctx, 'budgie://institution/1');
        await core.expectId(ctx, 'Institution.Page', 10_000);
        await core.scrollTo(ctx, 'AccountCard.Cash');
        await core.tapUntil(ctx, 'AccountCard.Cash', () => core.expectId(ctx, 'AccountDetails.Page', 5_000));
        await core.tapUntil(ctx, 'AccountDetails.ActionsButton', () => core.expectId(ctx, 'AccountDetails.ArchiveMenuButton', 5_000));
        await core.tapId(ctx, 'AccountDetails.ArchiveMenuButton');
        await core.expectId(ctx, 'HomePage.TotalBalance', 15_000);
        await accounts.openArchivedAccounts(ctx);
        await core.expectId(ctx, 'ArchivedAccountCard.E2E Broker');
        await core.scrollTo(ctx, 'ArchivedAccountCard.RestoreButton.Budgie Example Holdings');
        await core.tapId(ctx, 'ArchivedAccountCard.RestoreButton.Budgie Example Holdings');
        await core.expectNoId(ctx, 'ArchivedAccountCard.RestoreButton.Budgie Example Holdings', 10_000);
        await core.openLink(ctx, 'budgie://institution/1');
        await core.scrollTo(ctx, position);
        await core.tapUntil(ctx, position, () => core.expectId(ctx, 'CurrencyMarket.Header.BGTX', 10_000));
        const heldIn = screen.getByRole('button', { name: /^E2E Broker/ }).first();
        await scrollTo(screen, heldIn);
        await heldIn.tap();
        await core.expectId(ctx, 'AccountDetails.Page', 10_000);
        await core.tapUntil(ctx, 'AccountDetails.ActionsButton', () => core.expectId(ctx, 'Brokerage.SellButton', 5_000));
        await core.tapId(ctx, 'Brokerage.SellButton');
        await core.expectId(ctx, 'Brokerage.TradePage', 10_000);
        await typeDigits('Brokerage.QuantityInput', '1');
        await expect(core.byId(screen, 'Brokerage.PriceInput')).toHaveValue('120', { timeout: 10_000 });
        await expect(core.byId(screen, 'Brokerage.SaveButton')).toHaveText(/Sell · \$120/, { timeout: 3_000 });
        await saveTrade('AccountDetails.Page');
        await accounts.openArchivedAccounts(ctx);
        await core.expectId(ctx, 'ArchivedAccountCard.Budgie Euro Fund');
        await core.expectNoId(ctx, 'ArchivedAccountCard.E2E Broker');
    });
});
