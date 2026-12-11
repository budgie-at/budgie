import type { ThemePresetEnum } from '@budgie/contracts';

export const AppearancePageSelector = {
    Container: 'AppearancePage.Container',
    Theme: (presetKey: ThemePresetEnum) => `AppearancePage.Theme.${presetKey}` as const,
    CustomTheme: (themeId: number) => `AppearancePage.CustomTheme.${themeId}` as const,
    CustomThemeMenu: (themeId: number) => `AppearancePage.CustomThemeMenu.${themeId}` as const,
    RenameInput: (themeId: number) => `AppearancePage.RenameInput.${themeId}` as const,
    MenuRename: 'AppearancePage.Menu.Rename',
    MenuDuplicate: 'AppearancePage.Menu.Duplicate',
    MenuDelete: 'AppearancePage.Menu.Delete',
    CustomizeCard: 'AppearancePage.CustomizeCard',
    RandomThemeCard: 'AppearancePage.RandomThemeCard'
} as const;
