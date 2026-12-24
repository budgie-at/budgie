import { CategoryCreateEntitySchema, ReiconIconNameEnum, UserIconNameEnum } from '@budgie/contracts';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Schema from 'effect/Schema';

import { isDefined, isEmptyArray } from '@rnw-community/shared';

import { FALLBACK_REICON_GLYPH } from '../src/@generic/constant/fallback-reicon-glyph.constant';
import { LEGACY_REICON_ICONS } from '../src/@generic/constant/legacy-reicon-icons.constant';
import { getCachedReiconCatalogGlyphs, loadReiconCatalogGlyphs } from '../src/@generic/constant/reicon-catalog-glyphs-atom.constant';
import { REICON_CATALOG_GLYPHS } from '../src/@generic/constant/reicon-catalog-glyphs.constant';
import { REICON_CORE_GLYPHS, REICON_FILLED_GLYPHS, REICON_GLYPH_STYLES } from '../src/@generic/constant/reicon-core-glyphs.constant';
import { resolveReiconIcon } from '../src/@generic/utils/resolve-reicon-icon.util';
import { resolveSyncReiconGlyph } from '../src/@generic/utils/resolve-sync-reicon-glyph.util';

const REICON_ICON_COUNT = 2676;
const LEGACY_ICON_COUNT = 1878;
const MAX_CORE_ICON_COUNT = 400;
const ALL_REICON_GLYPHS = { ...REICON_CORE_GLYPHS, ...REICON_CATALOG_GLYPHS };

describe('REICON_GLYPHS split', () => {
    it('keepsCoreGlyphsSmallAndDisjointFromCatalog', () => {
        const coreKeys = Object.keys(REICON_CORE_GLYPHS);
        const catalogKeys = Object.keys(REICON_CATALOG_GLYPHS);
        const coreSet = new Set(coreKeys);

        expect(coreKeys.length).toBeGreaterThan(0);
        expect(coreKeys.length).toBeLessThan(MAX_CORE_ICON_COUNT);
        expect(catalogKeys.filter(key => coreSet.has(key))).toEqual([]);
        expect(coreKeys.length + catalogKeys.length).toBe(REICON_ICON_COUNT);
        expect(Object.keys(ALL_REICON_GLYPHS).sort()).toEqual(Object.values(ReiconIconNameEnum).sort());
    });

    it('drawsEveryReiconIconWithValidStyleIndexes', () => {
        expect(
            Object.entries(ALL_REICON_GLYPHS)
                .filter(
                    ([, paths]) =>
                        !isDefined(paths) ||
                        isEmptyArray(paths) ||
                        paths.some(([styleIndex]) => !isDefined(REICON_GLYPH_STYLES[styleIndex]))
                )
                .map(([name]) => name)
        ).toEqual([]);
    });

    it('drawsTheFilledStarAndFallback', () => {
        expect(Object.keys(REICON_FILLED_GLYPHS)).toEqual([ReiconIconNameEnum.STAR]);
        expect(isEmptyArray(REICON_FILLED_GLYPHS[ReiconIconNameEnum.STAR] ?? [])).toBe(false);
        expect(isEmptyArray(FALLBACK_REICON_GLYPH)).toBe(false);
    });

    it.effect('resolvesCoreSynchronouslyAndCatalogAfterLazyLoad', () =>
        Effect.gen(function* () {
            const catalogOnlyIcon = Object.values(ReiconIconNameEnum).find(icon => !isDefined(REICON_CORE_GLYPHS[icon]));

            expect(isDefined(catalogOnlyIcon)).toBe(true);
            if (!isDefined(catalogOnlyIcon)) {
                return;
            }

            expect(getCachedReiconCatalogGlyphs()).toBeNull();
            expect(resolveSyncReiconGlyph(ReiconIconNameEnum.HELP_CIRCLE)).toEqual(FALLBACK_REICON_GLYPH);
            expect(resolveSyncReiconGlyph(ReiconIconNameEnum.STAR, 'Filled')).toEqual(REICON_FILLED_GLYPHS[ReiconIconNameEnum.STAR]);
            expect(resolveSyncReiconGlyph(catalogOnlyIcon)).toBeNull();

            const loadedCatalog = yield* loadReiconCatalogGlyphs;

            expect(getCachedReiconCatalogGlyphs()).toBe(loadedCatalog);
            expect(resolveSyncReiconGlyph(catalogOnlyIcon)).toEqual(REICON_CATALOG_GLYPHS[catalogOnlyIcon]);
        })
    );
});

describe('LEGACY_REICON_ICONS', () => {
    it('mapsAllSavedUserIconNameEnumValues', () => {
        expect(Object.keys(LEGACY_REICON_ICONS)).toHaveLength(LEGACY_ICON_COUNT);
        expect(Object.keys(LEGACY_REICON_ICONS).sort()).toEqual(Object.values(UserIconNameEnum).sort());
    });

    it('resolvesEveryLegacyIconToACanonicalGlyph', () => {
        for (const icon of Object.values(UserIconNameEnum)) {
            expect(resolveReiconIcon(icon)).toBe(LEGACY_REICON_ICONS[icon]);
            expect(Object.keys(ALL_REICON_GLYPHS)).toContain(resolveReiconIcon(icon));
        }
    });

    it.effect('preservesSavedBikeIdWhileResolvingToBicycle', () =>
        Effect.gen(function* () {
            const category = yield* Schema.decodeEffect(CategoryCreateEntitySchema)({
                title: 'legacyCategory',
                icon: UserIconNameEnum.Bike,
                parentId: null
            });

            expect(category.icon).toBe(UserIconNameEnum.Bike);
            expect(resolveReiconIcon(UserIconNameEnum.Bike)).toBe(ReiconIconNameEnum.BICYCLE);
        })
    );
});

describe('canonicalSavedIcons', () => {
    it.effect('validatesNamespacedSelectionsWithoutChangingPersistedIds', () =>
        Effect.gen(function* () {
            for (const icon of [ReiconIconNameEnum.BICYCLE, ReiconIconNameEnum.HOME, ReiconIconNameEnum.HEART]) {
                const category = yield* Schema.decodeEffect(CategoryCreateEntitySchema)({
                    title: 'e2eCategory',
                    icon,
                    parentId: null
                });

                expect(category.icon).toBe(icon);
                expect(resolveReiconIcon(icon)).toBe(icon);
            }
        })
    );
});
