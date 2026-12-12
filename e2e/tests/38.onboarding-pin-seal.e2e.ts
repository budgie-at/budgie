import * as b from '../support/budgie/core.ts';
import { enterPin } from '../support/budgie/security.ts';
import { test } from '../support/budgie/test.ts';

test('38 onboarding PIN seal', { tags: ['onboarding'] }, async ({ budgie }) => {
    const ctx = budgie.ctx;
    await budgie.start({ fixture: '38-onboarding.db', wait: 'none' });

    await b.phase('create and confirm PIN', async () => {
        await b.expectId(ctx, 'OnboardingWelcome.StartButton', 30_000);
        await b.tapId(ctx, 'OnboardingWelcome.StartButton');
        await b.expectId(ctx, 'OnboardingAccounts.CASH', 3_000);
        await b.tapId(ctx, 'OnboardingAccounts.CASH');
        await b.tapId(ctx, 'OnboardingAccounts.AddButton');
        await b.expectSettledId(ctx, 'OnboardingKey.PinOption');
        await ctx.app.restart();
        await b.expectId(ctx, 'OnboardingKey.PinOption', 30_000);
        await b.tapId(ctx, 'OnboardingKey.PinOption');
        await b.expectId(ctx, 'PinPage.Digit.1', 3_000);
        await enterPin(ctx, '1234');
        await b.expectText(ctx, 'Confirm your PIN', 3_000);
        await enterPin(ctx, '4321');
        await b.expectText(ctx, "PINs don't match. Try again.", 3_000);
        await b.tapId(ctx, 'OnboardingStepLayout.BackButton');
        await b.expectText(ctx, 'Create a Budgie PIN', 3_000);
        await enterPin(ctx, '1234');
        await ctx.screen.getByRole('button', { name: 'Choose a different PIN', exact: true }).first().tap();
        await b.expectText(ctx, 'Create a Budgie PIN', 3_000);
        await enterPin(ctx, '1234');
        await enterPin(ctx, '1234');
    });

    await b.phase('seal and resume at the chosen account', async () => {
        await b.expectId(ctx, 'OnboardingSeal.HoldButton', 3_000);
        await b.tapId(ctx, 'OnboardingSeal.HoldButton');
        await b.expectText(ctx, 'Use this PIN for Budgie?');
        await b.alertButton(ctx.screen, 'Cancel').tap();
        await b.expectId(ctx, 'OnboardingSeal.HoldButton');
        await b.expectNoId(ctx, 'OnboardingBalances.SaveButton');
    });

    await b.phase('restart before sealing keeps Cash but forgets the PIN', async () => {
        await ctx.app.restart();
        await b.expectText(ctx, 'Create a Budgie PIN', 30_000);
        await enterPin(ctx, '1234');
        await enterPin(ctx, '1234');
        await b.expectId(ctx, 'OnboardingSeal.HoldButton', 3_000);
        await b.tapId(ctx, 'OnboardingSeal.HoldButton');
        await b.expectText(ctx, 'Use this PIN for Budgie?');
        await b.alertButton(ctx.screen, 'Use PIN').tap();
        await b.expectId(ctx, 'OnboardingBalances.SaveButton', 30_000);
        await b.expectId(ctx, 'OnboardingBalanceRow.1.Amount');
        await b.expectNoId(ctx, 'OnboardingStepLayout.BackButton');
        await b.expectSettledId(ctx, 'OnboardingBalances.SaveButton');
        await b.tapId(ctx, 'OnboardingBalances.SaveButton');
        await b.expectId(ctx, 'HomePage.TotalBalance', 30_000);
        await b.expectId(ctx, 'AccountCard.Cash');
        await b.expectId(ctx, 'AccountCard.AddBalance.Cash');
    });
});
