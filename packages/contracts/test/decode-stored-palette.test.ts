import { describe, it } from '@effect/vitest';
import { expect } from 'vitest';

import { DEFAULT_DARK_PALETTE } from '../src/theme/constant/default-dark-palette.constant';
import { DEFAULT_LIGHT_PALETTE } from '../src/theme/constant/default-light-palette.constant';
import { ColorRoleEnum } from '../src/theme/enum/color-role.enum';
import { ThemeModeEnum } from '../src/theme/enum/theme-mode.enum';
import { ThemePresetEnum } from '../src/theme/enum/theme-preset.enum';
import { decodeStoredPalette } from '../src/theme/utils/decode-stored-palette.util';
import { encodeStoredPalette } from '../src/theme/utils/encode-stored-palette.util';
import { rgb } from '../src/theme/utils/rgb.util';

const { LIGHT } = ThemeModeEnum;

describe('decodeStoredPalette', () => {
    it('round-trips an encoded palette', () => {
        const palette = {
            ...DEFAULT_LIGHT_PALETTE,
            roles: { ...DEFAULT_LIGHT_PALETTE.roles, [ColorRoleEnum.ACCENT]: rgb(1, 2, 3) },
            overrides: { 'positive-tile': rgb(4, 5, 6) },
            scales: { spacing: 1.1, radius: 0.5, text: 1.2, overrides: { 'radius-md': 3 } }
        };

        expect(decodeStoredPalette(encodeStoredPalette(palette), ThemePresetEnum.DEFAULT_LIGHT, LIGHT)).toEqual(palette);
    });

    it('fills missing roles, overrides and scales from the base preset', () => {
        const stored = JSON.stringify({ roles: { [ColorRoleEnum.ACCENT]: { red: 9, green: 9, blue: 9, alpha: 1 } } });
        const decoded = decodeStoredPalette(stored, ThemePresetEnum.DEFAULT_LIGHT, LIGHT);

        expect(decoded.roles[ColorRoleEnum.ACCENT]).toEqual(rgb(9, 9, 9));
        expect(decoded.roles[ColorRoleEnum.TEXT]).toEqual(DEFAULT_LIGHT_PALETTE.roles[ColorRoleEnum.TEXT]);
        expect(decoded.overrides).toEqual({});
        expect(decoded.scales).toEqual(DEFAULT_LIGHT_PALETTE.scales);
    });

    it('uses the dark Default palette for a DEFAULT_SYSTEM row stored in DARK mode', () => {
        expect(decodeStoredPalette('{}', ThemePresetEnum.DEFAULT_SYSTEM, ThemeModeEnum.DARK)).toEqual(DEFAULT_DARK_PALETTE);
        expect(decodeStoredPalette('{}', ThemePresetEnum.DEFAULT_SYSTEM, LIGHT)).toEqual(DEFAULT_LIGHT_PALETTE);
    });

    it('ignores unknown roles', () => {
        const stored = JSON.stringify({ roles: { NOT_A_ROLE: { red: 1, green: 1, blue: 1, alpha: 1 } } });

        expect(Object.keys(decodeStoredPalette(stored, ThemePresetEnum.DEFAULT_LIGHT, LIGHT).roles)).toEqual(
            Object.keys(DEFAULT_LIGHT_PALETTE.roles)
        );
    });

    it('falls back to the base palette for out-of-range channels', () => {
        const badChannel = JSON.stringify({ roles: { [ColorRoleEnum.ACCENT]: { red: 300, green: 0, blue: 0, alpha: 1 } } });
        const badAlpha = JSON.stringify({ roles: { [ColorRoleEnum.ACCENT]: { red: 1, green: 0, blue: 0, alpha: 2 } } });

        expect(decodeStoredPalette(badChannel, ThemePresetEnum.DEFAULT_LIGHT, LIGHT)).toEqual(DEFAULT_LIGHT_PALETTE);
        expect(decodeStoredPalette(badAlpha, ThemePresetEnum.DEFAULT_LIGHT, LIGHT)).toEqual(DEFAULT_LIGHT_PALETTE);
    });

    it('clamps stored scale multipliers', () => {
        const stored = JSON.stringify({ scales: { spacing: 5, radius: -2, text: 0 } });

        expect(decodeStoredPalette(stored, ThemePresetEnum.DEFAULT_LIGHT, LIGHT).scales).toMatchObject({
            spacing: 1.25,
            radius: 0,
            text: 0.85
        });
    });

    it('falls back to the base palette for undecodable input', () => {
        for (const bad of ['not json', '[]', '{"roles": 5}', null, undefined, 42]) {
            expect(decodeStoredPalette(bad, ThemePresetEnum.DEFAULT_DARK, ThemeModeEnum.DARK)).toEqual(DEFAULT_DARK_PALETTE);
        }
    });
});
