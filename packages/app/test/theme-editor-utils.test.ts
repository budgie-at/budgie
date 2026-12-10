import { ColorRoleEnum, DEFAULT_DARK_PALETTE, DEFAULT_LIGHT_PALETTE, ThemeModeEnum, ThemePresetEnum, rgb } from '@budgie/contracts';
import { describe, expect, it } from '@effect/vitest';

import { COLOR_ROLE_SECTION_ROLES } from '../src/theme/constant/color-role-section-roles.constant';
import { ThemeAdvancedRowKindEnum } from '../src/theme/enum/theme-advanced-row-kind.enum';
import { findContrastShortfall } from '../src/theme/utils/find-contrast-shortfall.util';
import { isSameColor } from '../src/theme/utils/is-same-color.util';
import { parseScaleStepInput } from '../src/theme/utils/parse-scale-step-input.util';
import { resolveScaleStepKey } from '../src/theme/utils/resolve-scale-step-key.util';
import { resolveThemeEditorSource } from '../src/theme/utils/resolve-theme-editor-source.util';
import { resolveTokenAutoSource } from '../src/theme/utils/resolve-token-auto-source.util';
import { searchAdvancedRows } from '../src/theme/utils/search-advanced-rows.util';
import { sliderRatio } from '../src/theme/utils/slider-ratio.util';
import { snapSliderValue } from '../src/theme/utils/snap-slider-value.util';

const RED = rgb(255, 0, 0);

describe('COLOR_ROLE_SECTION_ROLES', () => {
    it('maps each of the 22 roles to exactly one section', () => {
        const mapped = Object.values(COLOR_ROLE_SECTION_ROLES).flat();

        expect(mapped).toHaveLength(22);
        expect([...mapped].sort()).toEqual(Object.values(ColorRoleEnum).sort());
    });
});

describe('resolveTokenAutoSource', () => {
    it('walks a rule to its first role', () => {
        expect(resolveTokenAutoSource('default-fill')).toBe(ColorRoleEnum.ACCENT);
        expect(resolveTokenAutoSource('default-foreground')).toBe(ColorRoleEnum.ACCENT);
        expect(resolveTokenAutoSource('default-action-foreground')).toBe(ColorRoleEnum.ACCENT);
        expect(resolveTokenAutoSource('secondary-background')).toBe(ColorRoleEnum.BACKGROUND);
        expect(resolveTokenAutoSource('popover-border')).toBe(ColorRoleEnum.TEXT);
    });

    it('follows the light branch of a scheme rule', () => {
        expect(resolveTokenAutoSource('surface-disc')).toBe(ColorRoleEnum.TEXT_SECONDARY);
    });

    it('returns null for fixed colors and unknown names', () => {
        expect(resolveTokenAutoSource('tile-foreground')).toBeNull();
        expect(resolveTokenAutoSource('not-a-token')).toBeNull();
    });
});

describe('findContrastShortfall', () => {
    const lowContrastRoles = { ...DEFAULT_LIGHT_PALETTE.roles, [ColorRoleEnum.TEXT]: rgb(200, 200, 200) };

    it('returns null when text meets AA', () => {
        expect(findContrastShortfall(ColorRoleEnum.TEXT, DEFAULT_LIGHT_PALETTE.roles)).toBeNull();
        expect(findContrastShortfall(ColorRoleEnum.TEXT_SECONDARY, DEFAULT_LIGHT_PALETTE.roles)).toBeNull();
        expect(findContrastShortfall(ColorRoleEnum.TEXT_SECONDARY, DEFAULT_DARK_PALETTE.roles)).toBeNull();
    });

    it('returns the ratio when text is below 4.5', () => {
        expect(findContrastShortfall(ColorRoleEnum.TEXT, lowContrastRoles)).toBeLessThan(4.5);
    });

    it('never checks non-text roles', () => {
        expect(findContrastShortfall(ColorRoleEnum.ACCENT, lowContrastRoles)).toBeNull();
        expect(findContrastShortfall(ColorRoleEnum.WARNING, DEFAULT_LIGHT_PALETTE.roles)).toBeNull();
    });
});

describe('isSameColor', () => {
    it('compares all four channels', () => {
        expect(isSameColor(RED, rgb(255, 0, 0))).toBe(true);
        expect(isSameColor(RED, rgb(255, 0, 0, 0.5))).toBe(false);
        expect(isSameColor(RED, rgb(254, 0, 0))).toBe(false);
    });
});

describe('parseScaleStepInput', () => {
    it('accepts positive numbers up to 200', () => {
        expect(parseScaleStepInput('12')).toBe(12);
        expect(parseScaleStepInput('7.5')).toBe(7.5);
    });

    it('rejects empty, zero, negative, huge and non-numeric input', () => {
        for (const text of ['', '0', '-4', '201', 'abc']) {
            expect(parseScaleStepInput(text)).toBeNull();
        }
    });
});

describe('resolveScaleStepKey', () => {
    it('maps a scale step to the slider that drives it', () => {
        expect(resolveScaleStepKey('radius-md')).toBe('radius');
        expect(resolveScaleStepKey('text-lg')).toBe('text');
        expect(resolveScaleStepKey('padding-xs')).toBe('spacing');
        expect(resolveScaleStepKey('gap-2xl')).toBe('spacing');
        expect(resolveScaleStepKey('margin-md')).toBe('spacing');
    });
});

describe('slider math', () => {
    it('snaps a ratio to the step grid', () => {
        expect(snapSliderValue(0.5, 0, 2, 0.1)).toBe(1);
        expect(snapSliderValue(0, 0.85, 1.25, 0.05)).toBe(0.85);
        expect(snapSliderValue(1, 0.85, 1.25, 0.05)).toBe(1.25);
        expect(snapSliderValue(0.51, 0.85, 1.25, 0.05)).toBe(1.05);
        expect(snapSliderValue(-1, 0.85, 1.25, 0.05)).toBe(0.85);
        expect(snapSliderValue(2, 0.85, 1.25, 0.05)).toBe(1.25);
    });

    it('converts a value to a ratio', () => {
        expect(sliderRatio(1.05, 0.85, 1.25)).toBeCloseTo(0.5, 5);
        expect(sliderRatio(0, 0, 2)).toBe(0);
    });
});

describe('searchAdvancedRows', () => {
    it('matches every word against the token name', () => {
        const names = searchAdvancedRows('positive tile', new Set(), 50).rows.map(row => row.name);

        expect(names).toEqual(expect.arrayContaining(['positive-tile', 'positive-tile-deep']));
        expect(names).not.toContain('cyan-tile');
    });

    it('finds scale steps', () => {
        const { rows } = searchAdvancedRows('radius md', new Set(), 50);

        expect(rows).toContainEqual({ kind: ThemeAdvancedRowKindEnum.SCALE, name: 'radius-md' });
    });

    it('lists overridden rows first and reports the full total', () => {
        const result = searchAdvancedRows('', new Set(['chart-3']), 5);

        expect(result.rows).toHaveLength(5);
        expect(result.rows[0]?.name).toBe('chart-3');
        expect(result.total).toBeGreaterThan(100);
    });
});

describe('resolveThemeEditorSource', () => {
    it('uses the palette of the mode in effect for Default (System)', () => {
        const source = resolveThemeEditorSource(ThemePresetEnum.DEFAULT_SYSTEM, null, ThemeModeEnum.DARK);

        expect(source.mode).toBe(ThemeModeEnum.DARK);
        expect(source.customThemeId).toBeNull();
        expect(source.palette).toBe(DEFAULT_DARK_PALETTE);
        expect(source.basePalette).toBe(DEFAULT_DARK_PALETTE);
    });

    it('fixes the mode of a single-mode preset regardless of the device mode', () => {
        const source = resolveThemeEditorSource(ThemePresetEnum.DEFAULT_LIGHT, null, ThemeModeEnum.DARK);

        expect(source.mode).toBe(ThemeModeEnum.LIGHT);
        expect(source.palette).toBe(DEFAULT_LIGHT_PALETTE);
    });

    it('decodes a custom theme and keeps its base palette for reset', () => {
        const palette = { ...DEFAULT_DARK_PALETTE, roles: { ...DEFAULT_DARK_PALETTE.roles, [ColorRoleEnum.ACCENT]: RED } };
        const source = resolveThemeEditorSource(
            ThemePresetEnum.DEFAULT_SYSTEM,
            { id: 7, mode: ThemeModeEnum.DARK, basePresetKey: ThemePresetEnum.DEFAULT_DARK, palette: JSON.stringify(palette) },
            ThemeModeEnum.LIGHT
        );

        expect(source.customThemeId).toBe(7);
        expect(source.mode).toBe(ThemeModeEnum.DARK);
        expect(source.palette.roles[ColorRoleEnum.ACCENT]).toEqual(RED);
        expect(source.basePalette).toEqual(DEFAULT_DARK_PALETTE);
    });
});
