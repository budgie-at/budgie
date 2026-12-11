import { ThemeModeEnum } from '@budgie/contracts';
import * as AsyncResult from 'effect/reactivity/AsyncResult';
import { useUniwind } from 'uniwind';

import { useLiveAtomValue } from '../../@generic/hook/use-live-atom-value.hook';
import { themeEditorSourceAtom } from '../constant/theme-editor-source-atom.constant';

import type { ThemeEditorSourceInterface } from '../interface/theme-editor-source.interface';

export const useThemeEditorSource = (): ThemeEditorSourceInterface | null => {
    const { theme } = useUniwind();
    const currentMode = theme === 'dark' ? ThemeModeEnum.DARK : ThemeModeEnum.LIGHT;

    return AsyncResult.getOrElse(useLiveAtomValue(themeEditorSourceAtom(currentMode)), () => null);
};
