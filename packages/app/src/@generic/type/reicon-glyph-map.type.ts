import type { ReiconGlyphPathTupleType } from './reicon-glyph-path-tuple.type';
import type { ReiconIconNameEnum } from '@budgie/contracts';

export type ReiconGlyphMapType = Readonly<Partial<Record<ReiconIconNameEnum, readonly ReiconGlyphPathTupleType[]>>>;
