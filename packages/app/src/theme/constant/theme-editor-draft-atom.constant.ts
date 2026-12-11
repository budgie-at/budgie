import * as Atom from 'effect/reactivity/Atom';

import type { ThemePaletteInterface } from '@budgie/contracts';

export const themeEditorDraftAtom = Atom.family((_selectionKey: string) => Atom.make<ThemePaletteInterface | null>(null));
