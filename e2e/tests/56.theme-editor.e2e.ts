import { expect } from 'e2e';

import * as b from '../support/budgie/core.ts';
import { PENDING_ANDROID_PORT, test } from '../support/budgie/test.ts';

test('56 theme editor accent', { tags: ['settings'], platforms: PENDING_ANDROID_PORT }, async ({ budgie }) => {
    const { ctx } = budgie;
    const { screen } = ctx;
    const accentRow = () => b.byId(screen, 'ThemeEditor.ColorRow.ACCENT');
    const preview = () => b.byId(screen, 'ThemeEditor.Preview');

    await budgie.start({ fixture: '07.db' });

    await b.phase('open the editor on Default (System)', async () => {
        await b.openLink(ctx, 'budgie://settings/appearance/editor');
        await b.expectId(ctx, 'ThemeEditor.Container', 15_000);
        await b.expectText(ctx, /Creates a (Light|Dark) theme based on Default/u);
        await b.scrollToCentre(ctx, 'ThemeEditor.ColorRow.ACCENT');
        await expect(accentRow()).toHaveAccessibleName(/^Accent, #2B7FFF/u, { timeout: 5_000 });
    });

    await b.phase('change the accent through the hex field', async () => {
        await b.tapId(ctx, 'ThemeEditor.ColorRow.ACCENT');
        await b.expectId(ctx, 'ThemeColorPicker.HexInput', 10_000);
        await b.fillId(ctx, 'ThemeColorPicker.HexInput', 'FF0000');
        await b.done(ctx);
        await b.tapId(ctx, 'ThemeColorPicker.ApplyButton');
        await b.expectNoId(ctx, 'ThemeColorPicker.HexInput', 5_000);
    });

    await b.phase('the row and the preview follow the new accent', async () => {
        await expect(accentRow()).toHaveAccessibleName(/^Accent, #FF0000/u, { timeout: 10_000 });
        await expect(preview()).toHaveAccessibleName(/accent #FF0000/u, { timeout: 5_000 });
        await b.expectId(ctx, 'ThemeEditor.ColorRowReset.ACCENT');
    });

    await b.phase('the edit created a custom theme and is persisted', async () => {
        await b.expectId(ctx, 'ThemeEditor.MenuButton', 10_000);
        await b.openLink(ctx, 'budgie://settings/appearance');
        await b.expectId(ctx, 'AppearancePage.Container', 10_000);
        await b.scrollToCentre(ctx, 'AppearancePage.CustomTheme.1');
        await b.expectText(ctx, /\(edited\)/u, 10_000);
        await b.openLink(ctx, 'budgie://settings/appearance/editor');
        await b.expectId(ctx, 'ThemeEditor.Container', 15_000);
        await b.scrollToCentre(ctx, 'ThemeEditor.ColorRow.ACCENT');
        await expect(accentRow()).toHaveAccessibleName(/^Accent, #FF0000/u, { timeout: 10_000 });
    });

    await b.phase('reset to base restores the default accent', async () => {
        await b.tapId(ctx, 'ThemeEditor.MenuButton');
        await b.tapId(ctx, 'ThemeEditor.ResetToBaseItem');
        await expect(accentRow()).toHaveAccessibleName(/^Accent, #2B7FFF/u, { timeout: 10_000 });
    });

    await b.phase('My themes duplicates and deletes the custom theme', async () => {
        await b.openLink(ctx, 'budgie://settings?anchor=appearance');
        await b.scrollToCentre(ctx, 'SettingsPage.AppearanceCard');
        await b.tapId(ctx, 'SettingsPage.AppearanceCard');
        await b.expectId(ctx, 'AppearancePage.Container', 10_000);
        await b.scrollToCentre(ctx, 'AppearancePage.CustomThemeMenu.1');
        await b.tapId(ctx, 'AppearancePage.CustomThemeMenu.1');
        await b.tapId(ctx, 'AppearancePage.Menu.Duplicate');
        await b.expectId(ctx, 'AppearancePage.CustomTheme.2', 10_000);
        await b.tapId(ctx, 'AppearancePage.CustomThemeMenu.2');
        await b.tapId(ctx, 'AppearancePage.Menu.Delete');
        await b.expectNoId(ctx, 'AppearancePage.CustomTheme.2', 10_000);
    });
});
