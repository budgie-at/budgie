import * as b from '../support/budgie/core.ts';
import { PENDING_ANDROID_PORT, test } from '../support/budgie/test.ts';

test('55 appearance themes', { tags: ['settings'], platforms: PENDING_ANDROID_PORT }, async ({ budgie }) => {
    const { ctx } = budgie;

    await budgie.start({ fixture: '07.db' });

    await b.phase('settings opens the Appearance screen on Default', async () => {
        await b.openLink(ctx, 'budgie://settings?anchor=appearance');
        await b.scrollToCentre(ctx, 'SettingsPage.AppearanceCard');
        await b.tapId(ctx, 'SettingsPage.AppearanceCard');
        await b.expectId(ctx, 'AppearancePage.Container', 10_000);
        await b.expectId(ctx, 'AppearancePage.Theme.DEFAULT_SYSTEM.Selected', 5_000);
    });

    await b.phase('picking Midnight selects it', async () => {
        await b.scrollToCentre(ctx, 'AppearancePage.Theme.MIDNIGHT');
        await b.tapId(ctx, 'AppearancePage.Theme.MIDNIGHT');
        await b.scrollToCentre(ctx, 'AppearancePage.Theme.MIDNIGHT.Selected');
        await b.expectNoId(ctx, 'AppearancePage.Theme.DEFAULT_SYSTEM.Selected', 3_000);
    });

    await b.phase('back shows Midnight on the settings row', async () => {
        await b.tapId(ctx, 'PageHeader.BackButton');
        await b.expectId(ctx, 'SettingsPage.AppearanceValue', 10_000);
        await b.expectText(ctx, /^Midnight$/u, 5_000);
    });

    await b.phase('the choice survives reopening the screen, and Default can be restored', async () => {
        await b.tapId(ctx, 'SettingsPage.AppearanceCard');
        await b.expectId(ctx, 'AppearancePage.Container', 10_000);
        await b.scrollToCentre(ctx, 'AppearancePage.Theme.MIDNIGHT.Selected');
        await b.scrollToCentre(ctx, 'AppearancePage.Theme.DEFAULT_SYSTEM', 'up');
        await b.tapId(ctx, 'AppearancePage.Theme.DEFAULT_SYSTEM');
        await b.expectId(ctx, 'AppearancePage.Theme.DEFAULT_SYSTEM.Selected', 5_000);
    });

    await b.phase('random theme creates and selects a custom theme', async () => {
        await b.scrollToCentre(ctx, 'AppearancePage.RandomThemeCard', 'up');
        await b.tapId(ctx, 'AppearancePage.RandomThemeCard');
        await b.scrollToCentre(ctx, 'AppearancePage.CustomTheme.1');
        await b.expectText(ctx, /^Random theme$/u, 10_000);
        await b.scrollToCentre(ctx, 'AppearancePage.CustomTheme.1.Selected');
    });
});
