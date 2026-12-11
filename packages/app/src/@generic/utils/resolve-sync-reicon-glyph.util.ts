import { getCachedReiconCatalogGlyphs } from '../constant/reicon-catalog-glyphs-atom.constant';
import { REICON_CORE_GLYPHS, REICON_FILLED_GLYPHS } from '../constant/reicon-core-glyphs.constant';

import type { ReiconGlyphPathTupleType } from '../type/reicon-glyph-path-tuple.type';
import type { ReiconIconNameEnum } from '@budgie/contracts';
import type { IconWeight } from 'reicon-react-native';

export const resolveSyncReiconGlyph = (reiconIcon: ReiconIconNameEnum, weight?: IconWeight): readonly ReiconGlyphPathTupleType[] | null => {
    const filledGlyph = weight === 'Filled' ? REICON_FILLED_GLYPHS[reiconIcon] : null;

    return filledGlyph ?? REICON_CORE_GLYPHS[reiconIcon] ?? getCachedReiconCatalogGlyphs()?.[reiconIcon] ?? null;
};
