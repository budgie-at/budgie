import { ReiconIconNameEnum } from '@budgie/contracts';

import { REICON_CORE_GLYPHS } from './reicon-core-glyphs.constant';

import type { ReiconGlyphPathTupleType } from '../type/reicon-glyph-path-tuple.type';

export const FALLBACK_REICON_GLYPH: readonly ReiconGlyphPathTupleType[] = REICON_CORE_GLYPHS[ReiconIconNameEnum.HELP_CIRCLE] ?? [];
