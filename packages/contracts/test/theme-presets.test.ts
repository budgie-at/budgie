import { describe, it } from '@effect/vitest';
import { expect } from 'vitest';

import { DEFAULT_DARK_PALETTE } from '../src/theme/constant/default-dark-palette.constant';
import { DEFAULT_LIGHT_PALETTE } from '../src/theme/constant/default-light-palette.constant';
import { THEME_PRESET_NAMES } from '../src/theme/constant/theme-preset-names.constant';
import { THEME_PRESETS } from '../src/theme/constant/theme-presets.constant';
import { ColorRoleEnum } from '../src/theme/enum/color-role.enum';
import { ThemeModeEnum } from '../src/theme/enum/theme-mode.enum';
import { ThemePresetEnum } from '../src/theme/enum/theme-preset.enum';
import { contrastRatio } from '../src/theme/utils/contrast-ratio.util';
import { relativeLuminance } from '../src/theme/utils/relative-luminance.util';
import { resolvePresetMode } from '../src/theme/utils/resolve-preset-mode.util';
import { resolvePresetPalette } from '../src/theme/utils/resolve-preset-palette.util';
import { resolveThemeColors } from '../src/theme/utils/resolve-theme-colors.util';

import { parseRgb } from './support/parse-rgb.util';

import type { ThemePaletteInterface } from '../src/theme/interface/theme-palette.interface';

interface NamedPaletteInterface {
    readonly name: string;
    readonly mode: ThemeModeEnum;
    readonly palette: ThemePaletteInterface;
}

const AA_RATIO = 4.5;
const HIGH_CONTRAST_RATIO = 7;
const MIDPOINT_LUMINANCE = 0.5;
const SURFACE_ROLES = [ColorRoleEnum.BACKGROUND, ColorRoleEnum.GROUPED_BACKGROUND, ColorRoleEnum.ELEVATED_SURFACE];
const TEXT_ROLES = [ColorRoleEnum.TEXT, ColorRoleEnum.TEXT_SECONDARY];
const HUE_PREFIXES = ['default', 'positive', 'destructive', 'warning', 'cyan', 'violet', 'pink'];

const namedPalettes = Object.entries(THEME_PRESETS).flatMap(([name, preset]): NamedPaletteInterface[] =>
    'palette' in preset
        ? [{ name, mode: preset.mode, palette: preset.palette }]
        : [
              { name: `${name}.light`, mode: ThemeModeEnum.LIGHT, palette: preset.light },
              { name: `${name}.dark`, mode: ThemeModeEnum.DARK, palette: preset.dark }
          ]
);

const minimumTextRatio = (palette: ThemePaletteInterface) =>
    Math.min(
        ...TEXT_ROLES.flatMap(textRole =>
            SURFACE_ROLES.map(surfaceRole => contrastRatio(palette.roles[textRole], palette.roles[surfaceRole]))
        )
    );

describe('THEME_PRESETS', () => {
    it('defines every preset exactly once', () => {
        expect(Object.keys(THEME_PRESETS).toSorted()).toEqual(Object.values(ThemePresetEnum).toSorted());
    });

    it('names every preset key', () => {
        for (const presetKey of Object.values(ThemePresetEnum)) {
            expect(THEME_PRESET_NAMES[presetKey].length).toBeGreaterThan(0);
        }
    });

    it('gives each palette a background that matches its mode', () => {
        for (const { name, mode, palette } of namedPalettes) {
            const isLight = relativeLuminance(palette.roles[ColorRoleEnum.BACKGROUND]) > MIDPOINT_LUMINANCE;

            expect(isLight, name).toBe(mode === ThemeModeEnum.LIGHT);
        }
    });

    it('keeps text roles readable on background, grouped background and elevated surface (AA)', () => {
        for (const { name, palette } of namedPalettes) {
            for (const textRole of TEXT_ROLES) {
                for (const surfaceRole of SURFACE_ROLES) {
                    const ratio = contrastRatio(palette.roles[textRole], palette.roles[surfaceRole]);

                    expect(ratio, `${name} ${textRole} on ${surfaceRole}`).toBeGreaterThanOrEqual(AA_RATIO);
                }
            }
        }
    });

    it('keeps hue foregrounds readable on the surface (AA)', () => {
        for (const { name, palette } of namedPalettes) {
            const colors = resolveThemeColors(palette);
            const surface = parseRgb(colors['--color-surface']);

            for (const prefix of HUE_PREFIXES) {
                const ratio = contrastRatio(parseRgb(colors[`--color-${prefix}-foreground`]), surface);

                expect(ratio, `${name} ${prefix}-foreground`).toBeGreaterThanOrEqual(AA_RATIO);
            }
        }
    });

    it('lifts High contrast text to 7:1 on every surface', () => {
        const highContrast = namedPalettes.find(({ name }) => name === ThemePresetEnum.HIGH_CONTRAST);

        expect(highContrast).toBeDefined();
        expect(minimumTextRatio(highContrast?.palette ?? DEFAULT_LIGHT_PALETTE)).toBeGreaterThanOrEqual(HIGH_CONTRAST_RATIO);
    });
});

describe('resolvePresetPalette', () => {
    it('picks the Default palette by mode for the system preset', () => {
        expect(resolvePresetPalette(ThemePresetEnum.DEFAULT_SYSTEM, ThemeModeEnum.LIGHT)).toBe(DEFAULT_LIGHT_PALETTE);
        expect(resolvePresetPalette(ThemePresetEnum.DEFAULT_SYSTEM, ThemeModeEnum.DARK)).toBe(DEFAULT_DARK_PALETTE);
    });

    it('returns the fixed palette of a single-mode preset whatever mode is passed', () => {
        expect(resolvePresetPalette(ThemePresetEnum.DEFAULT_DARK, ThemeModeEnum.LIGHT)).toBe(DEFAULT_DARK_PALETTE);
        expect(resolvePresetPalette(ThemePresetEnum.SAND, ThemeModeEnum.DARK).roles[ColorRoleEnum.BACKGROUND]).not.toEqual(
            DEFAULT_DARK_PALETTE.roles[ColorRoleEnum.BACKGROUND]
        );
    });
});

describe('resolvePresetMode', () => {
    it('uses the caller mode for the system preset and the preset mode otherwise', () => {
        expect(resolvePresetMode(ThemePresetEnum.DEFAULT_SYSTEM, ThemeModeEnum.DARK)).toBe(ThemeModeEnum.DARK);
        expect(resolvePresetMode(ThemePresetEnum.DEFAULT_LIGHT, ThemeModeEnum.DARK)).toBe(ThemeModeEnum.LIGHT);
        expect(resolvePresetMode(ThemePresetEnum.MIDNIGHT, ThemeModeEnum.LIGHT)).toBe(ThemeModeEnum.DARK);
    });
});
