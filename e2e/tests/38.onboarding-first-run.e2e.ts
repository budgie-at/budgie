import * as b from '../support/budgie/core.ts';
import { PENDING_ANDROID_PORT, test } from '../support/budgie/test.ts';

test('38 onboarding first run', { tags: ['onboarding'], platforms: PENDING_ANDROID_PORT }, async ({ budgie }) => {
    const ctx = budgie.ctx;
    await budgie.start({ fixture: '38-onboarding.db', wait: 'none' });

    await b.phase('welcome, key, phone lock', async () => {
        await b.expectId(ctx, 'OnboardingWelcome.StartButton', 30_000);
        await b.tapId(ctx, 'OnboardingWelcome.StartButton');
        await b.expectId(ctx, 'OnboardingKey.PhoneLockOption', 3_000);
        await b.tapId(ctx, 'OnboardingKey.PhoneLockOption');
        await b.expectId(ctx, 'OnboardingPhoneLock.ContinueButton', 3_000);
        await b.tapId(ctx, 'OnboardingPhoneLock.ContinueButton');
    });

    await b.phase('accounts and balances', async () => {
        await b.expectId(ctx, 'OnboardingAccounts.CASH', 3_000);
        await b.tapId(ctx, 'OnboardingAccounts.CASH');
        await b.tapId(ctx, 'OnboardingAccounts.BANK');
        await b.tapId(ctx, 'OnboardingAccounts.AddButton');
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
        await b.fillId(ctx, 'OnboardingBalanceRow.1.Amount', '1234567');
        await b.expectId(ctx, 'OnboardingBalances.KeyboardSaveButton', 3_000);
        await b.expectText(ctx, 'Next', 3_000);
        await b.tapId(ctx, 'OnboardingStepLayout.BackButton');
        await b.expectId(ctx, 'OnboardingAccounts.CASH', 3_000);
        await b.tapId(ctx, 'OnboardingAccounts.AddButton');
        await b.expectId(ctx, 'OnboardingBalances.SaveButton', 3_000);
        await b.tapId(ctx, 'OnboardingBalances.SaveButton');
    });

    await b.phase('ai step, home', async () => {
        await b.expectId(ctx, 'OnboardingAi.NoThanksButton', 3_000);
        await b.tapId(ctx, 'OnboardingAi.NoThanksButton');
        await b.expectId(ctx, 'HomePage.TotalBalance', 30_000);
        await b.expectId(ctx, 'SecurityLockButton.Root');
        await b.expectNoId(ctx, 'AccountsEmptyState.AddAccountButton');
    });

    await b.phase('onboarding deep link is a no-op after first run', async () => {
        await b.openLink(ctx, 'budgie://onboarding');
        await b.expectId(ctx, 'HomePage.TotalBalance', 10_000);
        await b.expectNoId(ctx, 'OnboardingKey.PhoneLockOption');
    });
});
