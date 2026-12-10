import { describe, it } from '@effect/vitest';
import { expect } from 'vitest';

import { DEFAULT_DARK_PALETTE } from '../src/theme/constant/default-dark-palette.constant';
import { DEFAULT_LIGHT_PALETTE } from '../src/theme/constant/default-light-palette.constant';
import { THEME_PRESET_NAMES } from '../src/theme/constant/theme-preset-names.constant';
import { THEME_PRESETS } from '../src/theme/constant/theme-presets.constant';
import { ThemeModeEnum } from '../src/theme/enum/theme-mode.enum';
import { ThemePresetEnum } from '../src/theme/enum/theme-preset.enum';
import { resolvePresetMode } from '../src/theme/utils/resolve-preset-mode.util';
import { resolvePresetPalette } from '../src/theme/utils/resolve-preset-palette.util';

describe('THEME_PRESETS', () => {
    it('ships only the three Default presets in Phase 1', () => {
        expect(Object.keys(THEME_PRESETS).sort()).toEqual(
            [ThemePresetEnum.DEFAULT_DARK, ThemePresetEnum.DEFAULT_LIGHT, ThemePresetEnum.DEFAULT_SYSTEM].sort()
        );
    });

    it('names every preset key', () => {
        for (const presetKey of Object.values(ThemePresetEnum)) {
            expect(THEME_PRESET_NAMES[presetKey].length).toBeGreaterThan(0);
        }
    });
});

describe('resolvePresetPalette', () => {
    it('picks the Default palette by mode for the system preset', () => {
        expect(resolvePresetPalette(ThemePresetEnum.DEFAULT_SYSTEM, ThemeModeEnum.LIGHT)).toBe(DEFAULT_LIGHT_PALETTE);
        expect(resolvePresetPalette(ThemePresetEnum.DEFAULT_SYSTEM, ThemeModeEnum.DARK)).toBe(DEFAULT_DARK_PALETTE);
    });

    it('returns the fixed palette of a single-mode preset whatever mode is passed', () => {
        expect(resolvePresetPalette(ThemePresetEnum.DEFAULT_DARK, ThemeModeEnum.LIGHT)).toBe(DEFAULT_DARK_PALETTE);
    });

    it('falls back to Default for a template Phase 2 has not shipped yet', () => {
        expect(resolvePresetPalette(ThemePresetEnum.SAND, ThemeModeEnum.DARK)).toBe(DEFAULT_DARK_PALETTE);
    });
});

describe('resolvePresetMode', () => {
    it('uses the caller mode for the system preset and the preset mode otherwise', () => {
        expect(resolvePresetMode(ThemePresetEnum.DEFAULT_SYSTEM, ThemeModeEnum.DARK)).toBe(ThemeModeEnum.DARK);
        expect(resolvePresetMode(ThemePresetEnum.DEFAULT_LIGHT, ThemeModeEnum.DARK)).toBe(ThemeModeEnum.LIGHT);
        expect(resolvePresetMode(ThemePresetEnum.DEFAULT_DARK, ThemeModeEnum.LIGHT)).toBe(ThemeModeEnum.DARK);
    });
});
