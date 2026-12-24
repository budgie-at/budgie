import { expect } from 'e2e';

import * as b from '../support/budgie/core.ts';
import { test } from '../support/budgie/test.ts';

test('38 onboarding first run', { tags: ['onboarding'] }, async ({ budgie }) => {
    const ctx = budgie.ctx;
    await budgie.start({ fixture: '38-onboarding.db', wait: 'none' });

    await b.phase('preview the budget and return from restore', async () => {
        await b.expectId(ctx, 'OnboardingWelcome.StartButton', 30_000);
        await b.tapId(ctx, 'OnboardingWelcome.Page.1');
        await b.expectText(ctx, 'Left for groceries', 3_000);
        await b.tapId(ctx, 'OnboardingWelcome.RestoreButton');
        await b.expectId(ctx, 'OnboardingKey.RestoreButton', 3_000);
        await b.expectNoId(ctx, 'OnboardingKey.PinOption');
        await b.tapId(ctx, 'OnboardingStepLayout.BackButton');
        await b.expectId(ctx, 'OnboardingWelcome.StartButton', 3_000);
    });

    await b.phase('choose accounts before protection', async () => {
        await b.tapId(ctx, 'OnboardingWelcome.StartButton');
        await b.expectId(ctx, 'OnboardingAccounts.CASH', 3_000);
        await b.tapId(ctx, 'OnboardingAccounts.CASH');
        await b.tapId(ctx, 'OnboardingAccounts.BANK');
        await b.tapId(ctx, 'OnboardingAccounts.AddButton');
        await b.expectId(ctx, 'OnboardingKey.PhoneLockOption', 3_000);
        await b.expectNoId(ctx, 'OnboardingBalances.ImportToggle');
        await b.tapId(ctx, 'OnboardingKey.PhoneLockOption');
    });

    await b.phase('optional bank imports and manual balances', async () => {
        await b.expectId(ctx, 'OnboardingBalances.SaveButton', 3_000);
        const importToggle = 'OnboardingBalances.ImportToggle';
        const importOptions = [
            'OnboardingBalances.MonobankOption',
            'OnboardingBalances.EuBanksOption',
            'OnboardingBalances.StatementOption'
        ];
        await b.scrollTo(ctx, importToggle);
        for (const option of importOptions) {
            await b.expectNoId(ctx, option);
        }
        await b.tapId(ctx, importToggle);
        for (const option of importOptions) {
            await b.scrollTo(ctx, option);
            await b.expectId(ctx, option);
        }
        await b.scrollTo(ctx, importToggle, 'up');
        await b.tapId(ctx, importToggle);
        for (const option of importOptions) {
            await b.expectNoId(ctx, option);
        }
        await b.scrollTo(ctx, 'OnboardingBalanceRow.1.Amount', 'up');
        await b.fillFocusedId(ctx, 'OnboardingBalanceRow.1.Amount', '1234567');
        if (b.isIos(ctx)) {
            await b.expectId(ctx, 'OnboardingBalances.KeyboardSaveButton', 3_000);
            await b.expectText(ctx, 'Next', 3_000);
        } else {
            const cash = b.byId(ctx.screen, 'OnboardingBalanceRow.1.Amount');
            await expect(cash).toBeFocused();
            await expect(cash).toHaveValue('1,234,567');
            await b.expectId(ctx, 'OnboardingBalances.SaveButton');
        }
        await b.tapId(ctx, 'OnboardingStepLayout.BackButton');
        await b.expectId(ctx, 'OnboardingAccounts.CASH', 3_000);
        await b.tapId(ctx, 'OnboardingAccounts.AddButton');
        await b.expectId(ctx, 'OnboardingKey.PhoneLockOption', 3_000);
        await b.tapId(ctx, 'OnboardingKey.PhoneLockOption');
        await b.expectId(ctx, 'OnboardingBalances.SaveButton', 3_000);
        await b.fillFocusedId(ctx, 'OnboardingBalanceRow.1.Amount', '125');
        if (b.isIos(ctx)) {
            await b.tapId(ctx, 'OnboardingBalances.KeyboardSaveButton');
            await b.expectText(ctx, 'Done', 3_000);
            await b.tapId(ctx, 'OnboardingBalances.KeyboardSaveButton');
        } else {
            await expect(b.byId(ctx.screen, 'OnboardingBalanceRow.1.Amount')).toHaveValue('125');
            const bank = b.byId(ctx.screen, 'OnboardingBalanceRow.2.Amount');
            await bank.tap();
            await expect(bank).toBeFocused();
            await expect(b.byId(ctx.screen, 'OnboardingBalances.SaveButton').getByText('Done', { exact: true })).toBeVisible();
        }
        await b.expectId(ctx, 'OnboardingBalances.SaveButton', 3_000);
        await b.tapId(ctx, 'OnboardingBalances.SaveButton');
    });

    await b.phase('home without an AI setup prompt', async () => {
        await b.expectId(ctx, 'HomePage.TotalBalance', 30_000);
        await b.expectId(ctx, 'SecurityLockButton.Root');
        await b.expectId(ctx, 'AccountCard.Balance.Cash.125');
        await b.expectNoId(ctx, 'AccountsEmptyState.AddAccountButton');
    });

    await b.phase('onboarding deep link is a no-op after first run', async () => {
        await b.openLink(ctx, 'budgie://onboarding');
        await b.expectId(ctx, 'HomePage.TotalBalance', 10_000);
        await b.expectNoId(ctx, 'OnboardingKey.PhoneLockOption');
    });
});
