import { describe, it } from '@effect/vitest';
import { expect } from 'vitest';

import { DEFAULT_LIGHT_PALETTE } from '../src/theme/constant/default-light-palette.constant';
import { ColorRoleEnum } from '../src/theme/enum/color-role.enum';
import { applyPalettePatch } from '../src/theme/utils/apply-palette-patch.util';
import { rgb } from '../src/theme/utils/rgb.util';

describe('applyPalettePatch', () => {
    it('replaces only the patched roles', () => {
        const next = applyPalettePatch(DEFAULT_LIGHT_PALETTE, { roles: { [ColorRoleEnum.ACCENT]: rgb(1, 2, 3) } });

        expect(next.roles[ColorRoleEnum.ACCENT]).toEqual(rgb(1, 2, 3));
        expect(next.roles[ColorRoleEnum.TEXT]).toEqual(DEFAULT_LIGHT_PALETTE.roles[ColorRoleEnum.TEXT]);
    });

    it('adds overrides and removes the ones patched to null', () => {
        const withOverride = applyPalettePatch(DEFAULT_LIGHT_PALETTE, {
            overrides: { 'positive-tile': rgb(4, 5, 6), 'pink-tile': rgb(7, 8, 9) }
        });
        const removed = applyPalettePatch(withOverride, { overrides: { 'positive-tile': null } });

        expect(withOverride.overrides).toEqual({ 'positive-tile': rgb(4, 5, 6), 'pink-tile': rgb(7, 8, 9) });
        expect(removed.overrides).toEqual({ 'pink-tile': rgb(7, 8, 9) });
    });

    it('patches multipliers, replaces the scale override map and clamps', () => {
        const first = applyPalettePatch(DEFAULT_LIGHT_PALETTE, { scales: { radius: 9, overrides: { 'radius-md': 3 } } });
        const second = applyPalettePatch(first, { scales: { text: 1.1 } });

        expect(first.scales).toEqual({ spacing: 1, radius: 2, text: 1, overrides: { 'radius-md': 3 } });
        expect(second.scales).toEqual({ spacing: 1, radius: 2, text: 1.1, overrides: { 'radius-md': 3 } });
        expect(applyPalettePatch(second, { scales: { overrides: {} } }).scales.overrides).toEqual({});
    });

    it('ignores undefined roles and scales', () => {
        const next = applyPalettePatch(DEFAULT_LIGHT_PALETTE, {
            roles: { [ColorRoleEnum.ACCENT]: undefined },
            scales: { spacing: undefined, radius: undefined, text: undefined }
        });

        expect(next).toEqual(DEFAULT_LIGHT_PALETTE);
    });

    it('does not mutate the input palette', () => {
        const before = structuredClone(DEFAULT_LIGHT_PALETTE);

        applyPalettePatch(DEFAULT_LIGHT_PALETTE, { roles: { [ColorRoleEnum.ACCENT]: rgb(1, 2, 3) } });

        expect(DEFAULT_LIGHT_PALETTE).toEqual(before);
    });
});
