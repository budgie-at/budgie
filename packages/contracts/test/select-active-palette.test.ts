import { describe, it } from '@effect/vitest';
import { expect } from 'vitest';

import { DEFAULT_DARK_PALETTE } from '../src/theme/constant/default-dark-palette.constant';
import { DEFAULT_LIGHT_PALETTE } from '../src/theme/constant/default-light-palette.constant';
import { THEME_PRESET_NAMES } from '../src/theme/constant/theme-preset-names.constant';
import { ColorRoleEnum } from '../src/theme/enum/color-role.enum';
import { ThemeModeEnum } from '../src/theme/enum/theme-mode.enum';
import { ThemePresetEnum } from '../src/theme/enum/theme-preset.enum';
import { buildThemeRestorePatch } from '../src/theme/utils/build-theme-restore-patch.util';
import { rgb } from '../src/theme/utils/rgb.util';
import { selectActivePalette } from '../src/theme/utils/select-active-palette.util';

import type { ThemePaletteInterface } from '../src/theme/interface/theme-palette.interface';

const customTheme = (palette: string) => ({
    id: 7,
    name: 'Night owl',
    basePresetKey: ThemePresetEnum.DEFAULT_DARK,
    mode: ThemeModeEnum.DARK,
    palette
});

describe('selectActivePalette', () => {
    it('picks the Default palette that matches the system mode for DEFAULT_SYSTEM', () => {
        const light = selectActivePalette(ThemePresetEnum.DEFAULT_SYSTEM, null, ThemeModeEnum.LIGHT);
        const dark = selectActivePalette(ThemePresetEnum.DEFAULT_SYSTEM, null, ThemeModeEnum.DARK);

        expect(light).toEqual({
            selection: { presetKey: ThemePresetEnum.DEFAULT_SYSTEM },
            name: THEME_PRESET_NAMES[ThemePresetEnum.DEFAULT_SYSTEM],
            mode: ThemeModeEnum.LIGHT,
            palette: DEFAULT_LIGHT_PALETTE
        });
        expect(dark.mode).toBe(ThemeModeEnum.DARK);
        expect(dark.palette).toEqual(DEFAULT_DARK_PALETTE);
    });

    it('ignores the system mode for a single-mode preset', () => {
        const active = selectActivePalette(ThemePresetEnum.DEFAULT_LIGHT, null, ThemeModeEnum.DARK);

        expect(active.mode).toBe(ThemeModeEnum.LIGHT);
        expect(active.palette).toEqual(DEFAULT_LIGHT_PALETTE);
        expect(active.name).toBe('Default Light');
    });

    it('decodes the stored palette of a custom theme and uses its own name and mode', () => {
        const active = selectActivePalette(
            ThemePresetEnum.DEFAULT_SYSTEM,
            customTheme(JSON.stringify(DEFAULT_DARK_PALETTE)),
            ThemeModeEnum.LIGHT
        );

        expect(active.selection).toEqual({ customThemeId: 7 });
        expect(active.name).toBe('Night owl');
        expect(active.mode).toBe(ThemeModeEnum.DARK);
        expect(active.palette).toEqual(DEFAULT_DARK_PALETTE);
    });

    it('falls back to the base preset palette when the stored JSON is broken', () => {
        const active = selectActivePalette(ThemePresetEnum.DEFAULT_SYSTEM, customTheme('not json'), ThemeModeEnum.LIGHT);

        expect(active.palette).toEqual(DEFAULT_DARK_PALETTE);
    });
});

describe('buildThemeRestorePatch', () => {
    const accent = ColorRoleEnum.ACCENT;
    const current: ThemePaletteInterface = {
        ...DEFAULT_LIGHT_PALETTE,
        overrides: { 'default-fill': rgb(1, 2, 3), 'positive-fill': rgb(4, 5, 6) }
    };
    const target: ThemePaletteInterface = {
        ...DEFAULT_LIGHT_PALETTE,
        roles: { ...DEFAULT_LIGHT_PALETTE.roles, [accent]: rgb(9, 9, 9) },
        overrides: { 'positive-fill': rgb(7, 8, 9) }
    };

    it('restores every role and the scales of the target', () => {
        const patch = buildThemeRestorePatch(current, target);

        expect(patch.roles).toBe(target.roles);
        expect(patch.scales).toBe(target.scales);
    });

    it('keeps the target overrides and nulls the ones only the current palette has', () => {
        expect(buildThemeRestorePatch(current, target).overrides).toEqual({ 'default-fill': null, 'positive-fill': rgb(7, 8, 9) });
    });
});
