import type { ThemeCustomSelectionInterface } from '../interface/theme-custom-selection.interface';
import type { ThemeSelectionType } from '../type/theme-selection.type';

export const isCustomThemeSelection = (selection: ThemeSelectionType): selection is ThemeCustomSelectionInterface =>
    'customThemeId' in selection;
