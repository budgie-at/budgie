import * as Effect from 'effect/Effect';
import * as Atom from 'effect/reactivity/Atom';

import { isDefined } from '@rnw-community/shared';

import type { ReiconGlyphMapType } from '../type/reicon-glyph-map.type';

let cachedReiconCatalogGlyphs: ReiconGlyphMapType | null = null;

export const getCachedReiconCatalogGlyphs = (): ReiconGlyphMapType | null => cachedReiconCatalogGlyphs;

export const loadReiconCatalogGlyphs = Effect.gen(function* () {
    if (isDefined(cachedReiconCatalogGlyphs)) {
        return cachedReiconCatalogGlyphs;
    }

    const { REICON_CATALOG_GLYPHS } = yield* Effect.promise(() => import('./reicon-catalog-glyphs.constant'));
    cachedReiconCatalogGlyphs = REICON_CATALOG_GLYPHS;

    return REICON_CATALOG_GLYPHS;
});

export const reiconCatalogGlyphsAtom = Atom.make(loadReiconCatalogGlyphs.pipe(Effect.tapCause(Effect.logError))).pipe(Atom.keepAlive);
