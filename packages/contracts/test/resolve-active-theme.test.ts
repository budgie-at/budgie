import { describe, it } from '@effect/vitest';
import { expect } from 'vitest';

import { DEFAULT_LIGHT_PALETTE } from '../src/theme/constant/default-light-palette.constant';
import { ColorRoleEnum } from '../src/theme/enum/color-role.enum';
import { ThemeModeEnum } from '../src/theme/enum/theme-mode.enum';
import { ThemePresetEnum } from '../src/theme/enum/theme-preset.enum';
import { encodeStoredPalette } from '../src/theme/utils/encode-stored-palette.util';
import { resolveActiveTheme } from '../src/theme/utils/resolve-active-theme.util';
import { resolveThemeColors } from '../src/theme/utils/resolve-theme-colors.util';
import { rgb } from '../src/theme/utils/rgb.util';

const settings = (activeThemeKey: ThemePresetEnum, activeCustomThemeId: number | null) => ({ activeThemeKey, activeCustomThemeId });

describe('resolveActiveTheme', () => {
    it('gives DEFAULT_SYSTEM both palettes and the system Uniwind theme', () => {
        const resolved = resolveActiveTheme(settings(ThemePresetEnum.DEFAULT_SYSTEM, null), null);

        expect(resolved.uniwindTheme).toBe('system');
        expect(resolved.light?.['--color-surface']).toBe('rgb(255, 255, 255)');
        expect(resolved.dark?.['--color-surface']).toBe('rgb(0, 0, 0)');
        expect(resolved.light?.['--padding-md']).toBe('0.571rem');
        expect(resolved.dark?.['--radius-md']).toBe('0.571rem');
    });

    it('resolves the base preset when the active custom theme row is missing', () => {
        const resolved = resolveActiveTheme(settings(ThemePresetEnum.DEFAULT_LIGHT, 9), null);

        expect(resolved).toEqual(resolveActiveTheme(settings(ThemePresetEnum.DEFAULT_LIGHT, null), null));
    });

    it('fixes the mode for DEFAULT_LIGHT and DEFAULT_DARK and leaves the other side null', () => {
        const light = resolveActiveTheme(settings(ThemePresetEnum.DEFAULT_LIGHT, null), null);
        const dark = resolveActiveTheme(settings(ThemePresetEnum.DEFAULT_DARK, null), null);

        expect(light).toMatchObject({ uniwindTheme: 'light', dark: null });
        expect(light.light?.['--color-surface']).toBe('rgb(255, 255, 255)');
        expect(dark).toMatchObject({ uniwindTheme: 'dark', light: null });
        expect(dark.dark?.['--color-surface']).toBe('rgb(0, 0, 0)');
    });

    it('resolves the active custom theme from its stored palette', () => {
        const palette = { ...DEFAULT_LIGHT_PALETTE, roles: { ...DEFAULT_LIGHT_PALETTE.roles, [ColorRoleEnum.ACCENT]: rgb(1, 2, 3) } };
        const customTheme = {
            id: 7,
            basePresetKey: ThemePresetEnum.DEFAULT_SYSTEM,
            mode: ThemeModeEnum.LIGHT,
            palette: encodeStoredPalette(palette)
        };
        const resolved = resolveActiveTheme(settings(ThemePresetEnum.DEFAULT_SYSTEM, 7), customTheme);

        expect(resolved).toMatchObject({ uniwindTheme: 'light', dark: null });
        expect(resolved.light?.['--color-default-fill']).toBe(resolveThemeColors(palette)['--color-default-fill']);
        expect(resolved.light?.['--color-default-fill']).toBe('rgb(1, 2, 3)');
    });

    it('ignores a custom row that is not the active one', () => {
        const customTheme = { id: 7, basePresetKey: ThemePresetEnum.DEFAULT_LIGHT, mode: ThemeModeEnum.LIGHT, palette: '{}' };

        expect(resolveActiveTheme(settings(ThemePresetEnum.DEFAULT_DARK, null), customTheme).uniwindTheme).toBe('dark');
    });

    it('resolves a template preset to its fixed mode', () => {
        expect(resolveActiveTheme(settings(ThemePresetEnum.SAND, null), null).uniwindTheme).toBe('light');
        expect(resolveActiveTheme(settings(ThemePresetEnum.MIDNIGHT, null), null).uniwindTheme).toBe('dark');
    });

    it('survives corrupt stored JSON by resolving the base preset', () => {
        const customTheme = { id: 3, basePresetKey: ThemePresetEnum.DEFAULT_DARK, mode: ThemeModeEnum.DARK, palette: 'garbage' };
        const resolved = resolveActiveTheme(settings(ThemePresetEnum.DEFAULT_DARK, 3), customTheme);

        expect(resolved.dark?.['--color-surface']).toBe('rgb(0, 0, 0)');
    });
});
